import type { NormPoint, NormRect } from '../detection/types'

export type FitMode = 'contain' | 'cover'

/** Where the video image actually lands inside its container, in CSS pixels. */
export interface FitRect {
  x: number
  y: number
  width: number
  height: number
  /** Container pixels per source pixel. */
  scale: number
}

/**
 * Reproduces the CSS `object-fit` box for a video of `srcW x srcH` rendered
 * into a `dstW x dstH` container. The overlay maps detections through this same
 * rect, so the HUD stays glued to the face at any window size.
 */
export function computeFitRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  mode: FitMode = 'contain',
): FitRect {
  if (!(srcW > 0) || !(srcH > 0) || !(dstW > 0) || !(dstH > 0)) {
    return { x: 0, y: 0, width: Math.max(dstW, 0), height: Math.max(dstH, 0), scale: 1 }
  }
  const scale =
    mode === 'cover' ? Math.max(dstW / srcW, dstH / srcH) : Math.min(dstW / srcW, dstH / srcH)
  const width = srcW * scale
  const height = srcH * scale
  return { x: (dstW - width) / 2, y: (dstH - height) / 2, width, height, scale }
}

/** Normalized point -> container pixels. */
export function normPointToPixels(p: NormPoint, fit: FitRect): { x: number; y: number } {
  return { x: fit.x + p.x * fit.width, y: fit.y + p.y * fit.height }
}

/** Normalized rect -> container pixels. */
export function normRectToPixels(
  r: NormRect,
  fit: FitRect,
): { x: number; y: number; w: number; h: number } {
  return { x: fit.x + r.x * fit.width, y: fit.y + r.y * fit.height, w: r.w * fit.width, h: r.h * fit.height }
}

/**
 * The SDK reports `boundingBox` in pixels of the frame that was handed to it;
 * keypoints are already normalized. This converts the box to the same
 * normalized space so both can be treated identically from here on.
 */
export function pixelBoxToNormRect(
  box: { originX: number; originY: number; width: number; height: number },
  frameW: number,
  frameH: number,
): NormRect {
  if (!(frameW > 0) || !(frameH > 0)) return { x: 0, y: 0, w: 0, h: 0 }
  return {
    x: box.originX / frameW,
    y: box.originY / frameH,
    w: box.width / frameW,
    h: box.height / frameH,
  }
}

/** Horizontal flip for a mirrored (selfie) preview. */
export function mirrorRect(r: NormRect): NormRect {
  return { x: 1 - (r.x + r.w), y: r.y, w: r.w, h: r.h }
}

export function mirrorPoint(p: NormPoint): NormPoint {
  return { x: 1 - p.x, y: p.y }
}

/** Clamps a rect into [0,1] without inverting it (faces at the frame edge). */
export function clampRect(r: NormRect): NormRect {
  const x = Math.min(Math.max(r.x, 0), 1)
  const y = Math.min(Math.max(r.y, 0), 1)
  return { x, y, w: Math.max(Math.min(r.x + r.w, 1) - x, 0), h: Math.max(Math.min(r.y + r.h, 1) - y, 0) }
}

export function rectCenter(r: NormRect): NormPoint {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
}

export function rectArea(r: NormRect): number {
  return Math.max(r.w, 0) * Math.max(r.h, 0)
}

/** Intersection over union; 0 when the rects do not overlap. */
export function rectIoU(a: NormRect, b: NormRect): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(x2 - x1, 0) * Math.max(y2 - y1, 0)
  if (inter <= 0) return 0
  const union = rectArea(a) + rectArea(b) - inter
  return union > 0 ? inter / union : 0
}

/** Distance between rect centers, normalized units. */
export function centerDistance(a: NormRect, b: NormRect): number {
  const ca = rectCenter(a)
  const cb = rectCenter(b)
  return Math.hypot(ca.x - cb.x, ca.y - cb.y)
}
