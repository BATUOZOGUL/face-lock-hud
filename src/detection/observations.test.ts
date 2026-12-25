import type { Detection } from '@mediapipe/tasks-vision'
import { describe, expect, it } from 'vitest'
import { toObservations } from './observations'

/** Shapes a MediaPipe Detection exactly as the task documents it. */
function detection(
  box: { originX: number; originY: number; width: number; height: number } | undefined,
  score?: number,
  keypoints: Array<{ x: number; y: number }> = [],
): Detection {
  return {
    boundingBox: box ? { ...box, angle: 0 } : undefined,
    categories:
      score === undefined
        ? []
        : [{ score, index: 0, categoryName: '', displayName: '' }],
    keypoints,
  } as Detection
}

const FRAME_W = 1280
const FRAME_H = 720

describe('toObservations', () => {
  it('normalizes the pixel bounding box against the submitted frame size', () => {
    const [face] = toObservations(
      [detection({ originX: 320, originY: 180, width: 256, height: 216 }, 0.87)],
      FRAME_W,
      FRAME_H,
      false,
    )
    expect(face.box.x).toBeCloseTo(0.25, 10)
    expect(face.box.y).toBeCloseTo(0.25, 10)
    expect(face.box.w).toBeCloseTo(0.2, 10)
    expect(face.box.h).toBeCloseTo(0.3, 10)
  })

  it('reads the confidence from categories[0].score', () => {
    const [face] = toObservations(
      [detection({ originX: 0, originY: 0, width: 128, height: 72 }, 0.9345)],
      FRAME_W,
      FRAME_H,
      false,
    )
    expect(face.score).toBeCloseTo(0.9345, 10)
  })

  it('reports a null score rather than inventing one when none is provided', () => {
    const [face] = toObservations(
      [detection({ originX: 0, originY: 0, width: 128, height: 72 })],
      FRAME_W,
      FRAME_H,
      false,
    )
    expect(face.score).toBeNull()
  })

  it('mirrors the box and the keypoints together for a selfie preview', () => {
    const [face] = toObservations(
      [
        detection({ originX: 0, originY: 180, width: 256, height: 216 }, 0.8, [
          { x: 0.05, y: 0.4 },
          { x: 0.15, y: 0.4 },
        ]),
      ],
      FRAME_W,
      FRAME_H,
      true,
    )
    // A face at the far left of the sensor appears at the far right, mirrored.
    expect(face.box.x).toBeCloseTo(0.8, 10)
    expect(face.box.w).toBeCloseTo(0.2, 10)
    expect(face.keypoints[0].x).toBeCloseTo(0.95, 10)
    expect(face.keypoints[1].x).toBeCloseTo(0.85, 10)
    // Keypoints stay inside the mirrored box.
    for (const kp of face.keypoints) {
      expect(kp.x).toBeGreaterThanOrEqual(face.box.x)
      expect(kp.x).toBeLessThanOrEqual(face.box.x + face.box.w)
    }
  })

  it('passes the SDK keypoints through untouched when not mirrored', () => {
    const [face] = toObservations(
      [
        detection({ originX: 320, originY: 180, width: 256, height: 216 }, 0.8, [
          { x: 0.3, y: 0.32 },
          { x: 0.4, y: 0.33 },
          { x: 0.35, y: 0.38 },
          { x: 0.35, y: 0.43 },
          { x: 0.26, y: 0.35 },
          { x: 0.44, y: 0.35 },
        ]),
      ],
      FRAME_W,
      FRAME_H,
      false,
    )
    expect(face.keypoints).toHaveLength(6)
    expect(face.keypoints[0]).toEqual({ x: 0.3, y: 0.32 })
  })

  it('clamps a face that hangs off the edge of the frame', () => {
    const [face] = toObservations(
      [detection({ originX: -100, originY: 0, width: 300, height: 300 }, 0.7)],
      FRAME_W,
      FRAME_H,
      false,
    )
    expect(face.box.x).toBe(0)
    expect(face.box.w).toBeCloseTo(200 / FRAME_W, 10)
  })

  it('skips detections without a bounding box', () => {
    expect(toObservations([detection(undefined, 0.9)], FRAME_W, FRAME_H, false)).toHaveLength(0)
  })

  it('returns every detection, with no cap on the number of faces', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      detection({ originX: i * 90, originY: 100, width: 80, height: 90 }, 0.8),
    )
    expect(toObservations(many, FRAME_W, FRAME_H, false)).toHaveLength(12)
  })

  it('yields nothing before the video reports its size', () => {
    expect(
      toObservations([detection({ originX: 10, originY: 10, width: 50, height: 50 }, 0.9)], 0, 0, false),
    ).toHaveLength(0)
  })
})
