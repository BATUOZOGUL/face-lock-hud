import type { TrackedFace } from '../detection/types'
import { normPointToPixels, normRectToPixels, type FitRect } from '../geometry/viewport'

type RGB = readonly [number, number, number]

const CYAN: RGB = [55, 231, 255]
const AMBER: RGB = [255, 196, 92]
const WHITE: RGB = [226, 244, 255]

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

/** `letterSpacing` is not in every TS DOM lib version; assigning it is harmless. */
type TextCtx = CanvasRenderingContext2D & { letterSpacing?: string }

const rgba = (c: RGB, a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp01(t), 3)

interface PixelRect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Twice-stroked path: a wide faint pass under a thin bright one. Reads as a
 * neon glow but costs a fraction of ctx.shadowBlur, which matters when ten
 * faces are on screen at 60fps.
 */
function glowStroke(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  color: RGB,
  alpha: number,
  width: number,
): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = rgba(color, alpha * 0.18)
  ctx.lineWidth = width * 3.2
  ctx.stroke(path)
  ctx.strokeStyle = rgba(color, alpha)
  ctx.lineWidth = width
  ctx.stroke(path)
}

/** The four animated L-shaped corner brackets. */
function cornerPath(rect: PixelRect, arm: number): Path2D {
  const { x, y, w, h } = rect
  const p = new Path2D()
  p.moveTo(x, y + arm)
  p.lineTo(x, y)
  p.lineTo(x + arm, y)

  p.moveTo(x + w - arm, y)
  p.lineTo(x + w, y)
  p.lineTo(x + w, y + arm)

  p.moveTo(x + w, y + h - arm)
  p.lineTo(x + w, y + h)
  p.lineTo(x + w - arm, y + h)

  p.moveTo(x + arm, y + h)
  p.lineTo(x, y + h)
  p.lineTo(x, y + h - arm)
  return p
}

/** Short ticks at the middle of each edge - the "reticle" read. */
function edgeTickPath(rect: PixelRect, tick: number): Path2D {
  const { x, y, w, h } = rect
  const cx = x + w / 2
  const cy = y + h / 2
  const p = new Path2D()
  p.moveTo(cx - tick, y)
  p.lineTo(cx + tick, y)
  p.moveTo(cx - tick, y + h)
  p.lineTo(cx + tick, y + h)
  p.moveTo(x, cy - tick)
  p.lineTo(x, cy + tick)
  p.moveTo(x + w, cy - tick)
  p.lineTo(x + w, cy + tick)
  return p
}

function drawLockOn(
  ctx: CanvasRenderingContext2D,
  rect: PixelRect,
  color: RGB,
  alpha: number,
  lock: number,
  timeMs: number,
): void {
  const ease = easeOutCubic(lock)
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const base = Math.max(rect.w, rect.h) * 0.62

  // A ring that collapses onto the face as the lock completes.
  const radius = base * (1 + (1 - ease) * 1.1)
  const ring = new Path2D()
  ring.arc(cx, cy, radius, 0, Math.PI * 2)
  glowStroke(ctx, ring, color, alpha * (1 - ease) * 0.55, 1.4)

  // ...and a spinning arc that hands off to the steady brackets.
  const spin = (timeMs * 0.006) % (Math.PI * 2)
  const sweep = new Path2D()
  sweep.arc(cx, cy, radius * 0.86, spin, spin + Math.PI * 0.45)
  sweep.arc(cx, cy, radius * 0.86, spin + Math.PI, spin + Math.PI * 1.45)
  glowStroke(ctx, sweep, color, alpha * (1 - ease) * 0.9, 2)
}

function drawScanline(
  ctx: CanvasRenderingContext2D,
  rect: PixelRect,
  color: RGB,
  alpha: number,
  timeMs: number,
  seed: number,
): void {
  if (rect.h < 24) return
  const phase = ((timeMs * 0.00028 + seed * 0.17) % 1 + 1) % 1
  const y = rect.y + phase * rect.h
  const gradient = ctx.createLinearGradient(rect.x, 0, rect.x + rect.w, 0)
  gradient.addColorStop(0, rgba(color, 0))
  gradient.addColorStop(0.5, rgba(color, alpha * 0.5))
  gradient.addColorStop(1, rgba(color, 0))

  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.w, rect.h)
  ctx.clip()
  ctx.strokeStyle = gradient
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(rect.x, y)
  ctx.lineTo(rect.x + rect.w, y)
  ctx.stroke()
  ctx.restore()
}

function drawKeypoints(
  ctx: CanvasRenderingContext2D,
  track: TrackedFace,
  fit: FitRect,
  color: RGB,
  alpha: number,
  radius: number,
): void {
  if (track.keypoints.length === 0) return
  for (const point of track.keypoints) {
    const { x, y } = normPointToPixels(point, fit)
    ctx.beginPath()
    ctx.arc(x, y, radius * 2.6, 0, Math.PI * 2)
    ctx.fillStyle = rgba(color, alpha * 0.12)
    ctx.fill()

    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = rgba(color, alpha * 0.95)
    ctx.fill()
  }
}

function drawConfidenceBar(
  ctx: CanvasRenderingContext2D,
  rect: PixelRect,
  color: RGB,
  alpha: number,
  score: number,
): void {
  const y = rect.y + rect.h + 6
  const w = rect.w
  ctx.fillStyle = rgba(color, alpha * 0.16)
  ctx.fillRect(rect.x, y, w, 2)
  ctx.fillStyle = rgba(color, alpha * 0.85)
  ctx.fillRect(rect.x, y, w * clamp01(score), 2)
}

function label(
  ctx: TextCtx,
  text: string,
  x: number,
  y: number,
  size: number,
  weight: number,
  color: RGB,
  alpha: number,
  spacing = '0.16em',
): void {
  ctx.letterSpacing = spacing
  ctx.font = `${weight} ${size}px ${MONO}`
  ctx.fillStyle = rgba(color, alpha)
  ctx.fillText(text, x, y)
  ctx.letterSpacing = '0em'
}

function measure(
  ctx: TextCtx,
  text: string,
  size: number,
  weight: number,
  spacing: string,
): number {
  ctx.letterSpacing = spacing
  ctx.font = `${weight} ${size}px ${MONO}`
  const width = ctx.measureText(text).width
  ctx.letterSpacing = '0em'
  return width
}

/** Dark backing so HUD text stays readable over a brightly lit face. */
function plate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
): void {
  ctx.fillStyle = `rgba(2,6,12,${alpha})`
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 4)
  else ctx.rect(x, y, w, h)
  ctx.fill()
}

/**
 * Draws the complete tracking HUD for one face.
 *
 * Pure rendering: every value it needs is already smoothed and animated on the
 * track, and geometry arrives in normalized units so the same call is correct
 * at any canvas size.
 */
export function drawFaceHud(
  ctx: CanvasRenderingContext2D,
  track: TrackedFace,
  fit: FitRect,
  timeMs: number,
): void {
  const presence = clamp01(track.presence)
  if (presence <= 0.01) return

  const acquiring = track.lock < 1
  const color = acquiring ? AMBER : CYAN
  const alpha = presence

  const box = normRectToPixels(track.box, fit)
  if (box.w <= 1 || box.h <= 1) return

  // The frame starts expanded and snaps in as the lock completes.
  const ease = easeOutCubic(track.lock)
  const grow = (1 - ease) * Math.min(box.w, box.h) * 0.42
  const rect: PixelRect = {
    x: box.x - grow,
    y: box.y - grow,
    w: box.w + grow * 2,
    h: box.h + grow * 2,
  }

  ctx.save()

  // Faint wash so the face reads as "selected" without hiding it.
  ctx.fillStyle = rgba(color, alpha * 0.045)
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)

  if (acquiring) drawLockOn(ctx, box, color, alpha, track.lock, timeMs)

  const breathe = 1 + Math.sin(timeMs * 0.0035 + track.id * 1.7) * 0.035
  const arm = Math.min(Math.max(Math.min(rect.w, rect.h) * 0.26, 9), 54) * breathe
  glowStroke(ctx, cornerPath(rect, arm), color, alpha * 0.95, 2)
  glowStroke(ctx, edgeTickPath(rect, Math.min(rect.w, rect.h) * 0.045), color, alpha * 0.5, 1.4)

  if (!acquiring) drawScanline(ctx, box, color, alpha, timeMs, track.id)

  drawKeypoints(
    ctx,
    track,
    fit,
    color,
    alpha * (0.35 + 0.65 * ease),
    Math.min(Math.max(Math.min(box.w, box.h) * 0.014, 1.3), 3.2),
  )

  if (track.score !== null) drawConfidenceBar(ctx, box, color, alpha, track.score)

  // ---- text block -------------------------------------------------------
  const textCtx = ctx as TextCtx
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  // Keeps a readout anchored to its face but always inside the visible image.
  const clampX = (width: number): number =>
    Math.min(Math.max(box.x, fit.x + 6), Math.max(fit.x + fit.width - width - 6, fit.x + 6))

  // Identity chip above the box.
  const chipWidth = measure(textCtx, track.label, 11, 700, '0.16em')
  const chipX = clampX(chipWidth)
  plate(ctx, chipX - 5, box.y - 21, chipWidth + 10, 17, alpha * 0.55)
  label(textCtx, track.label, chipX, box.y - 9, 11, 700, color, alpha * 0.95)

  const statusText = track.state === 'lost' ? 'SIGNAL LOST' : acquiring ? 'ACQUIRING' : 'TRACKING'
  const percent = track.score !== null ? `${(track.score * 100).toFixed(1)}%` : null
  const blink = 0.55 + 0.45 * Math.sin(timeMs * 0.006 + track.id)

  let y = box.y + box.h + (percent ? 26 : 22)
  // Keep the readout on screen for faces near the bottom edge.
  if (y + (percent ? 34 : 20) > fit.y + fit.height) y -= box.h + (percent ? 58 : 44)

  const blockWidth = Math.max(
    measure(textCtx, 'FACE LOCK', 12, 700, '0.22em'),
    measure(textCtx, statusText, 10, 500, '0.16em') + 11,
    percent ? measure(textCtx, percent, 10, 600, '0.16em') + 11 : 0,
  )
  const textX = clampX(blockWidth)
  // A dark plate keeps the readout legible over a brightly lit face.
  plate(ctx, textX - 6, y - 13, blockWidth + 12, percent ? 46 : 32, alpha * 0.55)

  label(textCtx, 'FACE LOCK', textX, y, 12, 700, color, alpha * 0.95, '0.22em')

  ctx.beginPath()
  ctx.arc(textX + 3, y + 13, 2.4, 0, Math.PI * 2)
  ctx.fillStyle = rgba(color, alpha * (track.state === 'lost' ? 0.3 : blink))
  ctx.fill()
  label(textCtx, statusText, textX + 11, y + 17, 10, 500, WHITE, alpha * 0.78)

  if (percent) label(textCtx, percent, textX + 11, y + 31, 10, 600, color, alpha * 0.85)

  ctx.restore()
}

/**
 * Viewport-level chrome: a frame around the live image plus an idle scan
 * indicator, so the screen still feels alive when no face is present.
 */
export function drawViewportFrame(
  ctx: CanvasRenderingContext2D,
  fit: FitRect,
  timeMs: number,
  faceCount: number,
  detectorReady: boolean,
): void {
  const inset = 10
  const rect: PixelRect = {
    x: fit.x + inset,
    y: fit.y + inset,
    w: Math.max(fit.width - inset * 2, 0),
    h: Math.max(fit.height - inset * 2, 0),
  }
  if (rect.w <= 0 || rect.h <= 0) return

  ctx.save()
  const arm = Math.min(28, Math.min(rect.w, rect.h) * 0.08)
  glowStroke(ctx, cornerPath(rect, arm), CYAN, 0.28, 1.2)

  if (detectorReady && faceCount === 0) {
    const pulse = 0.35 + 0.25 * Math.sin(timeMs * 0.0032)
    const cx = fit.x + fit.width / 2
    const cy = fit.y + fit.height / 2

    const cross = new Path2D()
    cross.moveTo(cx - 16, cy)
    cross.lineTo(cx - 5, cy)
    cross.moveTo(cx + 5, cy)
    cross.lineTo(cx + 16, cy)
    cross.moveTo(cx, cy - 16)
    cross.lineTo(cx, cy - 5)
    cross.moveTo(cx, cy + 5)
    cross.lineTo(cx, cy + 16)
    glowStroke(ctx, cross, CYAN, pulse, 1.2)

    const textCtx = ctx as TextCtx
    ctx.textAlign = 'center'
    label(textCtx, 'SCANNING FOR FACES', cx, cy + 38, 10, 600, CYAN, pulse * 0.9, '0.3em')
    ctx.textAlign = 'left'
  }
  ctx.restore()
}
