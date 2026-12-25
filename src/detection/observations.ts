import type { Detection } from '@mediapipe/tasks-vision'
import { clampRect, mirrorPoint, mirrorRect, pixelBoxToNormRect } from '../geometry/viewport'
import type { FaceObservation, NormPoint } from './types'

/**
 * Converts a MediaPipe `Detection[]` into normalized, display-space faces.
 *
 * Two different coordinate systems come out of the SDK and are unified here:
 *   - `boundingBox` is in PIXELS of the frame that was submitted
 *   - `keypoints`   are already normalized to [0,1]
 *
 * `mirrored` matches the CSS flip applied to a selfie preview, so the overlay
 * lands on the face the viewer is actually looking at.
 */
export function toObservations(
  detections: readonly Detection[],
  frameWidth: number,
  frameHeight: number,
  mirrored: boolean,
): FaceObservation[] {
  const out: FaceObservation[] = []

  for (const detection of detections) {
    const box = detection.boundingBox
    if (!box) continue

    let rect = pixelBoxToNormRect(box, frameWidth, frameHeight)
    if (mirrored) rect = mirrorRect(rect)
    rect = clampRect(rect)
    if (rect.w <= 0 || rect.h <= 0) continue

    const keypoints: NormPoint[] = []
    for (const kp of detection.keypoints ?? []) {
      if (!Number.isFinite(kp.x) || !Number.isFinite(kp.y)) continue
      keypoints.push(mirrored ? mirrorPoint({ x: kp.x, y: kp.y }) : { x: kp.x, y: kp.y })
    }

    const rawScore = detection.categories?.[0]?.score
    const score = typeof rawScore === 'number' && Number.isFinite(rawScore)
      ? Math.min(Math.max(rawScore, 0), 1)
      : null

    out.push({ box: rect, score, keypoints })
  }

  return out
}
