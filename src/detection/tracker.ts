import { centerDistance, rectArea, rectIoU } from '../geometry/viewport'
import type { FaceObservation, NormRect, TrackedFace } from './types'

export interface TrackerConfig {
  /** IoU above which an observation is confidently the same face. */
  iouThreshold: number
  /** Fallback: centers closer than this (normalized) may still match. */
  maxCenterDistance: number
  /** Minimum size similarity for a center-distance fallback match. */
  minSizeRatio: number
  /** How long a face survives without a detection before it is dropped. */
  retainMs: number
}

export const DEFAULT_TRACKER: TrackerConfig = {
  iouThreshold: 0.22,
  maxCenterDistance: 0.13,
  minSizeRatio: 0.45,
  retainMs: 420,
}

export function formatFaceLabel(id: number): string {
  return `FACE #${String(id).padStart(2, '0')}`
}

/**
 * Association score between a live track and a new observation.
 * IoU wins whenever the boxes actually overlap; the proximity fallback keeps
 * identity through fast motion, where consecutive boxes can miss each other.
 * Returns 0 when the pair must not be matched.
 */
export function matchScore(a: NormRect, b: NormRect, cfg: TrackerConfig): number {
  const iou = rectIoU(a, b)
  if (iou >= cfg.iouThreshold) return iou

  const areaA = rectArea(a)
  const areaB = rectArea(b)
  if (areaA <= 0 || areaB <= 0) return 0
  const sizeRatio = Math.min(areaA, areaB) / Math.max(areaA, areaB)
  if (sizeRatio < cfg.minSizeRatio) return 0

  const distance = centerDistance(a, b)
  if (distance > cfg.maxCenterDistance) return 0
  // Always below iouThreshold so a real overlap is preferred every time.
  return (1 - distance / cfg.maxCenterDistance) * sizeRatio * cfg.iouThreshold * 0.9
}

/**
 * Greedy IoU tracker that hands out stable temporary ids.
 *
 * The MediaPipe `Detection` type has no tracking id, so identity is derived
 * here instead of being faked from the SDK. Ids are monotonic and never reused,
 * so a face that leaves and comes back is honestly reported as a new track
 * rather than silently inheriting someone else's number.
 */
export class FaceTracker {
  private tracks: TrackedFace[] = []
  private nextId = 1
  private readonly config: TrackerConfig

  constructor(config: Partial<TrackerConfig> = {}) {
    this.config = { ...DEFAULT_TRACKER, ...config }
  }

  /** Live tracks, including ones currently fading out. */
  getTracks(): TrackedFace[] {
    return this.tracks
  }

  /** Faces actually visible right now (drives the FACES diagnostic). */
  countVisible(): number {
    let n = 0
    for (const t of this.tracks) if (t.state !== 'lost') n++
    return n
  }

  reset(): void {
    this.tracks = []
    this.nextId = 1
  }

  update(observations: FaceObservation[], nowMs: number): TrackedFace[] {
    const cfg = this.config
    const pairs: Array<{ track: number; obs: number; score: number }> = []

    for (let t = 0; t < this.tracks.length; t++) {
      for (let o = 0; o < observations.length; o++) {
        const score = matchScore(this.tracks[t].targetBox, observations[o].box, cfg)
        if (score > 0) pairs.push({ track: t, obs: o, score })
      }
    }
    pairs.sort((a, b) => b.score - a.score)

    const trackTaken = new Set<number>()
    const obsTaken = new Set<number>()
    for (const pair of pairs) {
      if (trackTaken.has(pair.track) || obsTaken.has(pair.obs)) continue
      trackTaken.add(pair.track)
      obsTaken.add(pair.obs)
      this.applyObservation(this.tracks[pair.track], observations[pair.obs], nowMs)
    }

    // Tracks with no observation this pass: keep them briefly so a one-frame
    // dropout does not destroy the id (and so the HUD can fade out).
    const survivors: TrackedFace[] = []
    for (let t = 0; t < this.tracks.length; t++) {
      const track = this.tracks[t]
      if (!trackTaken.has(t)) {
        track.misses++
        track.state = 'lost'
        if (nowMs - track.lastSeenMs > cfg.retainMs) continue
      }
      survivors.push(track)
    }
    this.tracks = survivors

    for (let o = 0; o < observations.length; o++) {
      if (obsTaken.has(o)) continue
      this.tracks.push(this.createTrack(observations[o], nowMs))
    }

    return this.tracks
  }

  private applyObservation(track: TrackedFace, obs: FaceObservation, nowMs: number): void {
    track.targetBox = obs.box
    track.targetKeypoints = obs.keypoints
    track.targetScore = obs.score
    track.lastSeenMs = nowMs
    track.misses = 0
    track.state = track.lock >= 1 ? 'tracking' : 'acquiring'
  }

  private createTrack(obs: FaceObservation, nowMs: number): TrackedFace {
    const id = this.nextId++
    return {
      id,
      label: formatFaceLabel(id),
      state: 'acquiring',
      box: { ...obs.box },
      targetBox: obs.box,
      keypoints: obs.keypoints.map((p) => ({ ...p })),
      targetKeypoints: obs.keypoints,
      score: obs.score,
      targetScore: obs.score,
      lock: 0,
      presence: 0,
      firstSeenMs: nowMs,
      lastSeenMs: nowMs,
      misses: 0,
    }
  }
}
