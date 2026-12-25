import {
  FaceDetector,
  FilesetResolver,
  type Detection,
  type ImageSource,
} from '@mediapipe/tasks-vision'
import {
  CDN_MODEL_URL,
  CDN_WASM_PATH,
  FACE_MODEL_URL,
  MEDIAPIPE_WASM_PATH,
  MIN_DETECTION_CONFIDENCE,
  MIN_SUPPRESSION_THRESHOLD,
  PREFERRED_DELEGATE,
} from '../config'

export interface DetectorInfo {
  delegate: 'GPU' | 'CPU'
  /** Whether the wasm runtime + model came from public/ or the fallback CDN. */
  assetSource: 'local' | 'cdn'
  modelName: string
}

export interface FaceDetectorEngine {
  readonly info: DetectorInfo
  /**
   * Runs one inference pass. `timestampMs` must increase between calls - the
   * engine enforces that, so callers can pass a raw clock value.
   *
   * `ImageSource` is the SDK's own input type: the live <video> element in the
   * app, or a canvas in the dev self-test.
   */
  detect(frame: ImageSource, timestampMs: number): Detection[]
  close(): void
}

interface AssetPlan {
  wasmPath: string
  modelUrl: string
  source: 'local' | 'cdn'
}

/**
 * Creates the MediaPipe Face Detector in VIDEO running mode.
 *
 * Uses exactly the documented surface:
 *   FilesetResolver.forVisionTasks(basePath)
 *   FaceDetector.createFromOptions(fileset, { baseOptions, runningMode, ... })
 *   faceDetector.detectForVideo(frame, timestampMs)
 *   faceDetector.close()
 *
 * Falls back local assets -> CDN assets, and GPU delegate -> CPU delegate, so a
 * machine without WebGL still runs.
 */
export async function createFaceDetectorEngine(): Promise<FaceDetectorEngine> {
  const plans: AssetPlan[] = [
    { wasmPath: MEDIAPIPE_WASM_PATH, modelUrl: FACE_MODEL_URL, source: 'local' },
    { wasmPath: CDN_WASM_PATH, modelUrl: CDN_MODEL_URL, source: 'cdn' },
  ]
  const delegates: Array<'GPU' | 'CPU'> = PREFERRED_DELEGATE === 'GPU' ? ['GPU', 'CPU'] : ['CPU']

  let lastError: unknown = null
  for (const plan of plans) {
    for (const delegate of delegates) {
      try {
        const fileset = await FilesetResolver.forVisionTasks(plan.wasmPath)
        const detector = await FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: plan.modelUrl, delegate },
          runningMode: 'VIDEO',
          minDetectionConfidence: MIN_DETECTION_CONFIDENCE,
          minSuppressionThreshold: MIN_SUPPRESSION_THRESHOLD,
        })
        return wrap(detector, {
          delegate,
          assetSource: plan.source,
          modelName: 'blaze_face_short_range',
        })
      } catch (err) {
        lastError = err
        console.warn(
          `[detector] init failed (assets=${plan.source}, delegate=${delegate}):`,
          err instanceof Error ? err.message : err,
        )
      }
    }
  }
  throw new Error(
    `Could not initialise the face detector. ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  )
}

function wrap(detector: FaceDetector, info: DetectorInfo): FaceDetectorEngine {
  let lastTimestamp = -1
  let closed = false

  return {
    info,
    detect(frame, timestampMs) {
      if (closed) return []
      // detectForVideo rejects non-monotonic timestamps.
      const ts = timestampMs > lastTimestamp ? timestampMs : lastTimestamp + 1
      lastTimestamp = ts
      return detector.detectForVideo(frame, ts).detections
    },
    close() {
      if (closed) return
      closed = true
      detector.close()
    },
  }
}
