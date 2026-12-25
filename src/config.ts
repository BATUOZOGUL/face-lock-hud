/**
 * Every tunable in one place. Nothing here is secret - the optional env vars
 * documented in .env.example only relocate the MediaPipe assets.
 */
function envString(key: string, fallback: string): string {
  const raw = (import.meta.env as Record<string, string | undefined>)[key]
  return raw !== undefined && raw !== '' ? raw : fallback
}

/** Vendored by scripts/prepare-assets.mjs; CDN is only a fallback. */
export const MEDIAPIPE_WASM_PATH = envString('VITE_MEDIAPIPE_WASM_PATH', '/vendor/mediapipe/wasm')
export const FACE_MODEL_URL = envString('VITE_FACE_MODEL_URL', '/models/blaze_face_short_range.tflite')

export const CDN_WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm'
export const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'

export const PREFERRED_DELEGATE: 'GPU' | 'CPU' =
  envString('VITE_FACE_DETECTOR_DELEGATE', 'GPU').toUpperCase() === 'CPU' ? 'CPU' : 'GPU'

/**
 * FaceDetectorOptions. The task exposes no maximum-face setting, so nothing
 * caps the number of simultaneously detected faces; a slightly relaxed
 * confidence keeps smaller/side-on faces in a group shot.
 */
export const MIN_DETECTION_CONFIDENCE = 0.45
export const MIN_SUPPRESSION_THRESHOLD = 0.3

/**
 * Inference cadence. Rendering runs at display rate regardless; running the
 * detector slower and interpolating between results is what keeps the HUD
 * smooth without burning a core.
 */
export const DETECTION_TARGET_HZ = 24
export const DETECTION_INTERVAL_MS = 1000 / DETECTION_TARGET_HZ

/** Requested camera constraints; the browser picks the closest it can do. */
export const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
}

/** How the video is fitted into its container - the overlay uses the same box. */
export const VIDEO_FIT = 'contain' as const

/** Diagnostics refresh rate (deliberately slow: it is the only React re-render). */
export const DIAGNOSTICS_INTERVAL_MS = 250
