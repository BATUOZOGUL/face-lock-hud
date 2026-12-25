/** A point in normalized [0,1] frame coordinates. */
export interface NormPoint {
  x: number
  y: number
}

/** An axis-aligned rectangle in normalized [0,1] frame coordinates. */
export interface NormRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * One face as reported by the SDK for a single frame, already converted from
 * the SDK's pixel bounding box into normalized display space (and mirrored if
 * the preview is mirrored). Everything downstream is resolution independent,
 * which is what keeps the overlay aligned when the window is resized.
 */
export interface FaceObservation {
  box: NormRect
  /** `categories[0].score` from the SDK; null when the model reports none. */
  score: number | null
  /** The SDK's normalized keypoints (BlazeFace returns 6 per face). */
  keypoints: NormPoint[]
}

export type TrackState = 'acquiring' | 'tracking' | 'lost'

/**
 * A face followed across frames. Identity (`id`) is assigned by our own
 * tracker - the MediaPipe Detection type carries no tracking id.
 */
export interface TrackedFace {
  /** Monotonically increasing, never reused within a session. */
  id: number
  /** Presentation label, e.g. "FACE #01". */
  label: string
  state: TrackState

  /** Smoothed geometry - this is what gets drawn. */
  box: NormRect
  /** Latest raw observation - what the smoothed box eases towards. */
  targetBox: NormRect
  keypoints: NormPoint[]
  targetKeypoints: NormPoint[]
  /** Smoothed confidence in [0,1], or null if the SDK reported none. */
  score: number | null
  targetScore: number | null

  /** 0..1 lock-on animation progress. */
  lock: number
  /** 0..1 opacity envelope; fades to 0 when the face is lost. */
  presence: number

  firstSeenMs: number
  lastSeenMs: number
  /** Consecutive detection passes with no match. */
  misses: number
}
