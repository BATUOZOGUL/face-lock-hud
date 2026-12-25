import { describe, expect, it } from 'vitest'
import {
  centerDistance,
  clampRect,
  computeFitRect,
  mirrorPoint,
  mirrorRect,
  normPointToPixels,
  normRectToPixels,
  pixelBoxToNormRect,
  rectIoU,
} from './viewport'

describe('computeFitRect', () => {
  it('letterboxes a 16:9 source in a square container (contain)', () => {
    const fit = computeFitRect(1280, 720, 800, 800, 'contain')
    expect(fit.width).toBe(800)
    expect(fit.height).toBe(450)
    expect(fit.x).toBe(0)
    expect(fit.y).toBe(175)
  })

  it('fills and crops the same source with cover', () => {
    const fit = computeFitRect(1280, 720, 800, 800, 'cover')
    expect(fit.height).toBe(800)
    expect(Math.round(fit.width)).toBe(1422)
    expect(fit.y).toBe(0)
    expect(fit.x).toBeLessThan(0)
  })

  it('pillarboxes when the container is wider than the source', () => {
    const fit = computeFitRect(720, 1280, 1000, 500, 'contain')
    expect(fit.height).toBe(500)
    expect(Math.round(fit.width)).toBe(281)
    expect(fit.y).toBe(0)
    expect(fit.x).toBeCloseTo((1000 - 281.25) / 2, 4)
  })

  it('degrades safely before the video has reported a size', () => {
    const fit = computeFitRect(0, 0, 640, 480, 'contain')
    expect(fit).toMatchObject({ x: 0, y: 0, width: 640, height: 480 })
  })
})

describe('coordinate mapping', () => {
  it('maps the frame centre to the centre of the fitted image', () => {
    const fit = computeFitRect(1280, 720, 800, 800, 'contain')
    const p = normPointToPixels({ x: 0.5, y: 0.5 }, fit)
    expect(p.x).toBeCloseTo(400, 6)
    expect(p.y).toBeCloseTo(400, 6)
  })

  it('keeps a box in the same place on the image after a resize', () => {
    const box = { x: 0.25, y: 0.4, w: 0.2, h: 0.3 }

    const small = computeFitRect(1280, 720, 640, 360, 'contain')
    const large = computeFitRect(1280, 720, 1920, 1080, 'contain')
    const a = normRectToPixels(box, small)
    const b = normRectToPixels(box, large)

    // Identical once expressed as a fraction of the rendered image.
    expect((a.x - small.x) / small.width).toBeCloseTo((b.x - large.x) / large.width, 10)
    expect((a.y - small.y) / small.height).toBeCloseTo((b.y - large.y) / large.height, 10)
    expect(a.w / small.width).toBeCloseTo(b.w / large.width, 10)
  })

  it('converts the SDK pixel bounding box into normalized units', () => {
    const rect = pixelBoxToNormRect({ originX: 320, originY: 180, width: 160, height: 120 }, 1280, 720)
    expect(rect).toMatchObject({ x: 0.25, y: 0.25 })
    expect(rect.w).toBeCloseTo(0.125, 10)
    expect(rect.h).toBeCloseTo(1 / 6, 10)
  })
})

describe('mirroring', () => {
  it('is its own inverse for rects and points', () => {
    const rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    const round = mirrorRect(mirrorRect(rect))
    expect(round.x).toBeCloseTo(rect.x, 12)
    expect(round.y).toBe(rect.y)
    expect(round.w).toBe(rect.w)
    expect(round.h).toBe(rect.h)
    expect(mirrorPoint(mirrorPoint({ x: 0.3, y: 0.8 })).x).toBeCloseTo(0.3, 12)
  })

  it('moves a left-hand box to the right-hand side', () => {
    expect(mirrorRect({ x: 0, y: 0.1, w: 0.25, h: 0.5 })).toMatchObject({ x: 0.75, w: 0.25 })
  })
})

describe('clampRect', () => {
  it('trims a face that hangs off the left edge without inverting it', () => {
    const rect = clampRect({ x: -0.1, y: 0.2, w: 0.3, h: 0.3 })
    expect(rect.x).toBe(0)
    expect(rect.w).toBeCloseTo(0.2, 10)
  })

  it('collapses a rect that is completely outside the frame', () => {
    expect(clampRect({ x: 1.4, y: 0.2, w: 0.2, h: 0.2 }).w).toBe(0)
  })
})

describe('rect metrics', () => {
  it('scores identical rects as a perfect overlap', () => {
    const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }
    expect(rectIoU(r, r)).toBeCloseTo(1, 10)
  })

  it('scores disjoint rects as zero', () => {
    expect(rectIoU({ x: 0, y: 0, w: 0.2, h: 0.2 }, { x: 0.5, y: 0.5, w: 0.2, h: 0.2 })).toBe(0)
  })

  it('computes a half-overlap correctly', () => {
    const a = { x: 0, y: 0, w: 0.2, h: 0.2 }
    const b = { x: 0.1, y: 0, w: 0.2, h: 0.2 }
    expect(rectIoU(a, b)).toBeCloseTo(1 / 3, 10)
  })

  it('measures centre distance', () => {
    const a = { x: 0, y: 0, w: 0.2, h: 0.2 }
    const b = { x: 0.3, y: 0, w: 0.2, h: 0.2 }
    expect(centerDistance(a, b)).toBeCloseTo(0.3, 10)
  })
})
