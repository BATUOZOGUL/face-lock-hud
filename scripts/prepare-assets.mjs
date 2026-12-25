/**
 * Vendors every runtime asset the MediaPipe Vision task needs into `public/`,
 * so the app runs without hitting a CDN (and keeps working offline).
 *
 *  - wasm  : copied out of node_modules/@mediapipe/tasks-vision/wasm
 *  - model : blaze_face_short_range.tflite, downloaded once and cached
 *
 * Idempotent: skips work that is already done. Never fails the build - if the
 * model download is unavailable the app falls back to the official CDN URL at
 * runtime (see src/detection/faceDetector.ts).
 */
import { createRequire } from 'node:module'
import { cp, mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const WASM_OUT = join(root, 'public', 'vendor', 'mediapipe', 'wasm')
const MODEL_OUT = join(root, 'public', 'models', 'blaze_face_short_range.tflite')
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite'

// FilesetResolver.forVisionTasks(basePath, /* useModule */ false) resolves to
// `vision_wasm_internal.*`, or `vision_wasm_nosimd_internal.*` when the browser
// lacks WebAssembly SIMD. Both variants are vendored; the ES-module variant is
// not, because we never pass useModule = true.
const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
]

const exists = (p) => stat(p).then(() => true, () => false)

function resolveWasmDir() {
  // The package exports each wasm file as an explicit subpath (but not its own
  // package.json), so resolve through those. Fall back to the bundle location.
  try {
    return dirname(require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.wasm'))
  } catch {
    return join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm')
  }
}

async function vendorWasm() {
  const wasmDir = resolveWasmDir()
  await mkdir(WASM_OUT, { recursive: true })

  let copied = 0
  for (const file of WASM_FILES) {
    const from = join(wasmDir, file)
    const to = join(WASM_OUT, file)
    const [src, dst] = await Promise.all([stat(from).catch(() => null), stat(to).catch(() => null)])
    if (!src) throw new Error(`missing ${file} in @mediapipe/tasks-vision`)
    if (dst && dst.size === src.size) continue
    await cp(from, to)
    copied++
  }
  console.log(copied ? `[assets] wasm runtime vendored (${copied} file(s))` : '[assets] wasm runtime up to date')
}

async function fetchModel() {
  if (await exists(MODEL_OUT)) {
    console.log('[assets] face detection model up to date')
    return
  }
  await mkdir(dirname(MODEL_OUT), { recursive: true })
  console.log('[assets] downloading blaze_face_short_range.tflite ...')
  const res = await fetch(MODEL_URL)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  await writeFile(MODEL_OUT, Buffer.from(await res.arrayBuffer()))
  console.log('[assets] model saved -> public/models/blaze_face_short_range.tflite')
}

try {
  await vendorWasm()
} catch (err) {
  console.error(`[assets] could not vendor the wasm runtime: ${err.message}`)
  console.error('[assets] run `npm install` first; the app will fall back to the jsDelivr CDN.')
}

try {
  await fetchModel()
} catch (err) {
  console.warn(`[assets] model download failed (${err.message}).`)
  console.warn('[assets] the app will fall back to the official Google-hosted model URL at runtime.')
}
