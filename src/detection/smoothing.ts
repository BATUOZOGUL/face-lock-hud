import type { NormPoint, NormRect, TrackedFace } from './types'

export interface SmoothingConfig {
  /** Time constant used when the face is nearly still - kills jitter. */
  restTauMs: number
  /** Time constant used when the face is moving fast - kills lag. */
  motionTauMs: number
  /** Normalized distance at which `motionTauMs` is fully applied. */
  motionScale: number
  /** Beyond this normalized jump we teleport instead of gliding. */
  snapDistance: number
  /** Time constant for the confidence readout. */
  scoreTauMs: number
  /** Lock-on animation duration. */
  lockMs: number
  /** Fade-out duration once a face is lost. */
  fadeMs: number
}

export const DEFAULT_SMOOTHING: SmoothingConfig = {
  restTauMs: 110,
  motionTauMs: 28,
  motionScale: 0.09,
  snapDistance: 0.34,
  scoreTauMs: 220,
  lockMs: 420,
  fadeMs: 240,
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/**
 * Frame-rate independent easing factor for an exponential filter: the result
 * of a given `tau` is identical whether we render at 30fps or 144fps.
 */
export function responseAlpha(dtMs: number, tauMs: number): number {
  if (!(dtMs > 0)) return 0
  if (!(tauMs > 0)) return 1
  return clamp01(1 - Math.exp(-dtMs / tauMs))
}

/**
 * Adaptive time constant: heavy smoothing while the face is still (no jitter),
 * light smoothing while it moves (no rubber-banding).
 */
export function adaptiveTau(distance: number, cfg: SmoothingConfig): number {
  const t = clamp01(distance / cfg.motionScale)
  return lerp(cfg.restTauMs, cfg.motionTauMs, t)
}

function rectDistance(a: NormRect, b: NormRect): number {
  return Math.hypot(a.x - b.x, a.y - b.y) + Math.hypot(a.w - b.w, a.h - b.h)
}

/** Eases `current` towards `target` in place-free fashion, returning a new rect. */
export function smoothRect(
  current: NormRect,
  target: NormRect,
  dtMs: number,
  cfg: SmoothingConfig = DEFAULT_SMOOTHING,
): NormRect {
  const distance = rectDistance(current, target)
  if (distance > cfg.snapDistance) return { ...target }
  const a = responseAlpha(dtMs, adaptiveTau(distance, cfg))
  return {
    x: lerp(current.x, target.x, a),
    y: lerp(current.y, target.y, a),
    w: lerp(current.w, target.w, a),
    h: lerp(current.h, target.h, a),
  }
}

export function smoothPoints(
  current: NormPoint[],
  target: NormPoint[],
  dtMs: number,
  cfg: SmoothingConfig = DEFAULT_SMOOTHING,
): NormPoint[] {
  if (current.length !== target.length) return target.map((p) => ({ ...p }))
  const out: NormPoint[] = new Array(target.length)
  for (let i = 0; i < target.length; i++) {
    const c = current[i]
    const t = target[i]
    const d = Math.hypot(c.x - t.x, c.y - t.y)
    if (d > cfg.snapDistance) {
      out[i] = { ...t }
      continue
    }
    const a = responseAlpha(dtMs, adaptiveTau(d, cfg))
    out[i] = { x: lerp(c.x, t.x, a), y: lerp(c.y, t.y, a) }
  }
  return out
}

/**
 * Advances every per-face animation by `dtMs`. Called once per rendered frame,
 * independently of the (slower) detection cadence - that decoupling is what
 * makes a 24Hz detector look like a 60fps lock-on.
 *
 * Mutates the tracks in place: this runs every frame, so it allocates nothing
 * beyond the replacement geometry objects.
 */
export function animateTracks(
  tracks: TrackedFace[],
  dtMs: number,
  cfg: SmoothingConfig = DEFAULT_SMOOTHING,
): void {
  for (const track of tracks) {
    track.box = smoothRect(track.box, track.targetBox, dtMs, cfg)
    track.keypoints = smoothPoints(track.keypoints, track.targetKeypoints, dtMs, cfg)

    if (track.targetScore !== null) {
      const a = responseAlpha(dtMs, cfg.scoreTauMs)
      track.score = track.score === null ? track.targetScore : lerp(track.score, track.targetScore, a)
    }

    const lockStep = cfg.lockMs > 0 ? dtMs / cfg.lockMs : 1
    track.lock = clamp01(track.lock + lockStep)

    const fadeStep = cfg.fadeMs > 0 ? dtMs / cfg.fadeMs : 1
    // Appearing faces fade in over the lock-on; lost faces fade out.
    const goal = track.state === 'lost' ? 0 : 1
    track.presence = clamp01(
      goal > track.presence
        ? Math.min(track.presence + fadeStep * 1.8, goal)
        : Math.max(track.presence - fadeStep, goal),
    )
  }
}
