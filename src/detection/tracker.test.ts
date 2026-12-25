import { describe, expect, it } from 'vitest'
import { FaceTracker, formatFaceLabel } from './tracker'
import type { FaceObservation, NormRect } from './types'

const face = (box: NormRect, score = 0.9): FaceObservation => ({ box, score, keypoints: [] })
const ids = (tracker: FaceTracker) => tracker.getTracks().map((t) => t.id)

describe('formatFaceLabel', () => {
  it('zero-pads to the FACE #NN form', () => {
    expect(formatFaceLabel(1)).toBe('FACE #01')
    expect(formatFaceLabel(12)).toBe('FACE #12')
    expect(formatFaceLabel(103)).toBe('FACE #103')
  })
})

describe('single face', () => {
  it('keeps one id while the face drifts across the frame', () => {
    const tracker = new FaceTracker()
    let x = 0.1
    tracker.update([face({ x, y: 0.3, w: 0.2, h: 0.25 })], 0)
    const id = tracker.getTracks()[0].id

    for (let frame = 1; frame <= 40; frame++) {
      x += 0.012
      tracker.update([face({ x, y: 0.3, w: 0.2, h: 0.25 })], frame * 40)
    }

    expect(tracker.getTracks()).toHaveLength(1)
    expect(tracker.getTracks()[0].id).toBe(id)
    expect(tracker.getTracks()[0].label).toBe('FACE #01')
  })

  it('survives a single dropped detection without losing the id', () => {
    const tracker = new FaceTracker()
    const box = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }
    tracker.update([face(box)], 0)
    const id = tracker.getTracks()[0].id

    tracker.update([], 40) // one missed pass
    expect(tracker.getTracks()[0].state).toBe('lost')
    expect(tracker.countVisible()).toBe(0)

    tracker.update([face(box)], 80)
    expect(tracker.getTracks()).toHaveLength(1)
    expect(tracker.getTracks()[0].id).toBe(id)
    expect(tracker.getTracks()[0].state).not.toBe('lost')
  })
})

describe('multiple faces', () => {
  const a = { x: 0.05, y: 0.3, w: 0.18, h: 0.22 }
  const b = { x: 0.40, y: 0.3, w: 0.18, h: 0.22 }
  const c = { x: 0.75, y: 0.3, w: 0.18, h: 0.22 }

  it('assigns one distinct id per face and reports the real count', () => {
    const tracker = new FaceTracker()
    tracker.update([face(a), face(b), face(c)], 0)

    expect(new Set(ids(tracker)).size).toBe(3)
    expect(tracker.countVisible()).toBe(3)
    expect(tracker.getTracks().map((t) => t.label)).toEqual(['FACE #01', 'FACE #02', 'FACE #03'])
  })

  it('does not swap ids when faces move towards each other', () => {
    const tracker = new FaceTracker()
    tracker.update([face(a), face(c)], 0)
    const [left, right] = tracker.getTracks()
    expect(left.id).not.toBe(right.id)

    // Walk both inwards until they nearly touch, feeding them in a shuffled
    // order so matching cannot rely on array position.
    for (let step = 1; step <= 12; step++) {
      const l = { ...a, x: a.x + step * 0.02 }
      const r = { ...c, x: c.x - step * 0.02 }
      tracker.update(step % 2 === 0 ? [face(r), face(l)] : [face(l), face(r)], step * 40)
    }

    const tracks = tracker.getTracks()
    expect(tracks).toHaveLength(2)
    const byId = new Map(tracks.map((t) => [t.id, t]))
    // The original left-hand track is still the left-hand one.
    expect(byId.get(left.id)!.targetBox.x).toBeLessThan(byId.get(right.id)!.targetBox.x)
  })

  it('keeps the remaining ids stable when one face leaves', () => {
    const tracker = new FaceTracker()
    tracker.update([face(a), face(b), face(c)], 0)
    const [first, second, third] = ids(tracker)

    // The middle face walks out of frame; retainMs elapses.
    tracker.update([face(a), face(c)], 40)
    tracker.update([face(a), face(c)], 600)

    expect(ids(tracker)).toEqual([first, third])
    expect(ids(tracker)).not.toContain(second)
    expect(tracker.countVisible()).toBe(2)
  })

  it('gives a re-entering face a fresh id instead of reusing an old one', () => {
    const tracker = new FaceTracker()
    tracker.update([face(a)], 0)
    const original = tracker.getTracks()[0].id

    tracker.update([], 40)
    tracker.update([], 800) // past retainMs - the track is dropped
    expect(tracker.getTracks()).toHaveLength(0)

    tracker.update([face(a)], 840)
    expect(tracker.getTracks()).toHaveLength(1)
    expect(tracker.getTracks()[0].id).toBeGreaterThan(original)
  })

  it('tracks ten simultaneous faces without merging them', () => {
    const tracker = new FaceTracker()
    const faces = Array.from({ length: 10 }, (_, i) =>
      face({ x: (i % 5) * 0.19, y: i < 5 ? 0.05 : 0.55, w: 0.14, h: 0.18 }),
    )
    tracker.update(faces, 0)
    tracker.update(faces, 40)

    expect(tracker.countVisible()).toBe(10)
    expect(new Set(ids(tracker)).size).toBe(10)
  })
})

describe('re-acquisition after fast motion', () => {
  it('matches a jump that leaves no overlap but stays close', () => {
    const tracker = new FaceTracker()
    tracker.update([face({ x: 0.3, y: 0.3, w: 0.1, h: 0.12 })], 0)
    const id = tracker.getTracks()[0].id

    // Moved by slightly more than its own width: IoU is 0, proximity saves it.
    tracker.update([face({ x: 0.41, y: 0.31, w: 0.1, h: 0.12 })], 40)

    expect(tracker.getTracks()).toHaveLength(1)
    expect(tracker.getTracks()[0].id).toBe(id)
  })

  it('refuses to match a far-away face of a very different size', () => {
    const tracker = new FaceTracker()
    tracker.update([face({ x: 0.05, y: 0.05, w: 0.08, h: 0.1 })], 0)
    tracker.update([face({ x: 0.7, y: 0.7, w: 0.25, h: 0.3 })], 40)

    const tracks = tracker.getTracks()
    expect(tracks).toHaveLength(2)
    expect(tracks[0].state).toBe('lost')
  })
})

describe('reset', () => {
  it('drops every track and restarts numbering', () => {
    const tracker = new FaceTracker()
    tracker.update([face({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 })], 0)
    tracker.reset()
    expect(tracker.getTracks()).toHaveLength(0)

    tracker.update([face({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 })], 0)
    expect(tracker.getTracks()[0].id).toBe(1)
  })
})
