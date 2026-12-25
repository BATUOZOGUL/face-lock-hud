import { describe, expect, it } from 'vitest'
import { DEFAULT_SMOOTHING, animateTracks, responseAlpha, smoothRect } from './smoothing'
import { FaceTracker } from './tracker'
import type { FaceObservation, NormRect, TrackedFace } from './types'

const rect = (x: number, y = 0.3, w = 0.2, h = 0.25): NormRect => ({ x, y, w, h })
const obs = (box: NormRect): FaceObservation => ({ box, score: 0.9, keypoints: [] })

function trackWith(box: NormRect): TrackedFace {
  const tracker = new FaceTracker()
  tracker.update([obs(box)], 0)
  return tracker.getTracks()[0]
}

describe('responseAlpha', () => {
  it('is bounded and monotonic in dt', () => {
    expect(responseAlpha(0, 100)).toBe(0)
    expect(responseAlpha(16, 100)).toBeGreaterThan(0)
    expect(responseAlpha(16, 100)).toBeLessThan(responseAlpha(32, 100))
    expect(responseAlpha(10_000, 100)).toBeCloseTo(1, 6)
  })

  it('is frame-rate independent', () => {
    // Two 8ms steps must land where one 16ms step lands.
    const tau = 90
    const oneBigStep = 1 - (1 - responseAlpha(16, tau))
    const twoSmallSteps = 1 - (1 - responseAlpha(8, tau)) * (1 - responseAlpha(8, tau))
    expect(twoSmallSteps).toBeCloseTo(oneBigStep, 12)
  })
})

describe('smoothRect', () => {
  it('moves towards the target without overshooting', () => {
    const from = rect(0.2)
    const to = rect(0.26)
    const next = smoothRect(from, to, 16)
    expect(next.x).toBeGreaterThan(from.x)
    expect(next.x).toBeLessThan(to.x)
  })

  it('converges onto a stationary target', () => {
    let current = rect(0.2)
    const target = rect(0.5)
    for (let i = 0; i < 200; i++) current = smoothRect(current, target, 16)
    expect(current.x).toBeCloseTo(target.x, 6)
    expect(current.w).toBeCloseTo(target.w, 6)
  })

  it('damps a small jitter far more than a real move', () => {
    const base = rect(0.4)
    const jitter = smoothRect(base, rect(0.403), 16)
    const move = smoothRect(base, rect(0.48), 16)

    const jitterFraction = (jitter.x - base.x) / 0.003
    const moveFraction = (move.x - base.x) / 0.08
    expect(jitterFraction).toBeLessThan(moveFraction)
  })

  it('teleports instead of gliding across a very large jump', () => {
    const next = smoothRect(rect(0.05), rect(0.85), 16)
    expect(next).toEqual(rect(0.85))
  })
})

describe('animateTracks', () => {
  it('completes the lock-on animation and fades a new face in', () => {
    const track = trackWith(rect(0.3))
    expect(track.lock).toBe(0)
    expect(track.presence).toBe(0)

    for (let i = 0; i < 60; i++) animateTracks([track], 16)

    expect(track.lock).toBe(1)
    expect(track.presence).toBe(1)
  })

  it('fades a lost face out to fully transparent', () => {
    const track = trackWith(rect(0.3))
    for (let i = 0; i < 60; i++) animateTracks([track], 16)
    expect(track.presence).toBe(1)

    track.state = 'lost'
    for (let i = 0; i < 40; i++) animateTracks([track], 16)
    expect(track.presence).toBe(0)
  })

  it('needs roughly the configured fade duration to disappear', () => {
    const track = trackWith(rect(0.3))
    for (let i = 0; i < 60; i++) animateTracks([track], 16)
    track.state = 'lost'

    let elapsed = 0
    while (track.presence > 0 && elapsed < 2000) {
      animateTracks([track], 16)
      elapsed += 16
    }
    expect(elapsed).toBeGreaterThanOrEqual(DEFAULT_SMOOTHING.fadeMs - 16)
    expect(elapsed).toBeLessThanOrEqual(DEFAULT_SMOOTHING.fadeMs + 32)
  })

  it('eases the drawn box towards the newest detection', () => {
    const tracker = new FaceTracker()
    tracker.update([obs(rect(0.2))], 0)
    const track = tracker.getTracks()[0]
    for (let i = 0; i < 60; i++) animateTracks([track], 16)

    tracker.update([obs(rect(0.3))], 1000)
    expect(track.box.x).toBeCloseTo(0.2, 6)

    animateTracks([track], 16)
    expect(track.box.x).toBeGreaterThan(0.2)
    expect(track.box.x).toBeLessThan(0.3)

    for (let i = 0; i < 120; i++) animateTracks([track], 16)
    expect(track.box.x).toBeCloseTo(0.3, 5)
  })

  it('smooths the confidence readout towards the reported score', () => {
    const tracker = new FaceTracker()
    tracker.update([{ box: rect(0.2), score: 0.5, keypoints: [] }], 0)
    const track = tracker.getTracks()[0]

    tracker.update([{ box: rect(0.2), score: 0.95, keypoints: [] }], 40)
    animateTracks([track], 16)
    expect(track.score).toBeGreaterThan(0.5)
    expect(track.score).toBeLessThan(0.95)

    for (let i = 0; i < 200; i++) animateTracks([track], 16)
    expect(track.score).toBeCloseTo(0.95, 4)
  })

  it('leaves the score null when the SDK reported none', () => {
    const tracker = new FaceTracker()
    tracker.update([{ box: rect(0.2), score: null, keypoints: [] }], 0)
    const track = tracker.getTracks()[0]
    animateTracks([track], 16)
    expect(track.score).toBeNull()
  })
})
