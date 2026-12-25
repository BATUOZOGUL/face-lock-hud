/**
 * Dev-only end-to-end check of the detection pipeline - open /?selftest=1
 *
 * A camera cannot be scripted, so this drives every other stage for real: the
 * MediaPipe runtime and model are loaded through the same
 * createFaceDetectorEngine() the app uses, inference runs through the same
 * detect() call, and the results flow through the same conversion, tracker,
 * smoothing and HUD drawing code.
 *
 * The multi-face frames are composed at 1280x720 with head crops sized like
 * people standing in front of a webcam, because BlazeFace is a short-range
 * model - a squashed contact sheet of thumbnails is not something it is meant
 * to detect, and testing it that way would prove nothing.
 *
 * The one fixture is MediaPipe's own published test image, fetched at runtime,
 * so no photo is committed to this repository. It needs a network connection;
 * the app itself does not.
 *
 * Excluded from production bundles by the `import.meta.env.DEV` guard in main.tsx.
 */
import { animateTracks } from '../detection/smoothing'
import { createFaceDetectorEngine, type FaceDetectorEngine } from '../detection/faceDetector'
import { toObservations } from '../detection/observations'
import { FaceTracker } from '../detection/tracker'
import { computeFitRect, normRectToPixels } from '../geometry/viewport'
import { drawFaceHud, drawViewportFrame } from '../overlay/drawHud'

const PORTRAIT = 'https://storage.googleapis.com/mediapipe-assets/portrait.jpg'

const FRAME_W = 1280
const FRAME_H = 720
const SLOTS = 3
/** Head-and-shoulders crop of the portrait, in normalized source units. */
const CROP = { x: 0.25, y: 0.03, w: 0.5, h: 0.42 }

interface Check {
  name: string
  pass: boolean
  info: string
}

const checks: Check[] = []
let timestamp = 0

function record(name: string, pass: boolean, info: string): void {
  checks.push({ name, pass, info })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} - ${info}`)
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
}

function blankFrame(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = FRAME_W
  canvas.height = FRAME_H
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createLinearGradient(0, 0, FRAME_W, FRAME_H)
  gradient.addColorStop(0, '#20303f')
  gradient.addColorStop(1, '#0a1119')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, FRAME_W, FRAME_H)
  ctx.fillStyle = 'rgba(255,255,255,0.08)'
  for (let i = 0; i < 400; i++) {
    ctx.fillRect(Math.random() * FRAME_W, Math.random() * FRAME_H, 14, 9)
  }
  return canvas
}

/**
 * Builds a webcam-sized frame holding `count` faces in fixed slots, so a face
 * that disappears leaves the others exactly where they were.
 */
function composeFaces(
  image: HTMLImageElement,
  count: number,
  drift: readonly number[] = [],
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = FRAME_W
  canvas.height = FRAME_H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#141d26'
  ctx.fillRect(0, 0, FRAME_W, FRAME_H)

  const sx = CROP.x * image.naturalWidth
  const sy = CROP.y * image.naturalHeight
  const sw = CROP.w * image.naturalWidth
  const sh = CROP.h * image.naturalHeight

  const slotW = FRAME_W / SLOTS
  const drawH = (slotW / sw) * sh
  const top = (FRAME_H - drawH) / 2

  for (let i = 0; i < count; i++) {
    ctx.drawImage(image, sx, sy, sw, sh, i * slotW + (drift[i] ?? 0), top, slotW, drawH)
  }
  return canvas
}

function detectOn(engine: FaceDetectorEngine, source: HTMLCanvasElement) {
  timestamp += 40
  return engine.detect(source, timestamp)
}

export async function runSelfTest(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="selftest">
      <h1>Face Lock - pipeline self test</h1>
      <p class="selftest-note">Runs the real detector, tracker and HUD renderer over composed 1280x720 frames.</p>
      <ol id="selftest-results"></ol>
      <h2>Rendered overlay (three detected faces)</h2>
      <div class="selftest-stage"><canvas id="selftest-canvas" width="1140" height="641"></canvas></div>
    </div>`

  const results = root.querySelector('#selftest-results') as HTMLElement
  const paint = () => {
    results.innerHTML = checks
      .map(
        (c) =>
          `<li class="${c.pass ? 'ok' : 'bad'}"><b>${c.pass ? 'PASS' : 'FAIL'}</b> ${c.name}<span>${c.info}</span></li>`,
      )
      .join('')
  }

  let engine: FaceDetectorEngine | null = null
  try {
    // ---- 1. detector construction (identical to the app's path) -----------
    const startedAt = performance.now()
    engine = await createFaceDetectorEngine()
    record(
      'detector initialises',
      true,
      `${Math.round(performance.now() - startedAt)}ms, delegate=${engine.info.delegate}, assets=${engine.info.assetSource}`,
    )
    paint()

    const portrait = await loadImage(PORTRAIT)

    // ---- 2. single face, with the optional fields the HUD relies on -------
    const single = detectOn(engine, composeFaces(portrait, 1))
    const first = single[0]
    record('detects a single face', single.length === 1, `${single.length} detection(s)`)
    record(
      'boundingBox is present and in frame pixels',
      Boolean(first?.boundingBox && first.boundingBox.width > 1),
      first?.boundingBox
        ? `origin=(${Math.round(first.boundingBox.originX)},${Math.round(first.boundingBox.originY)}) size=${Math.round(first.boundingBox.width)}x${Math.round(first.boundingBox.height)} of ${FRAME_W}x${FRAME_H}`
        : 'missing',
    )
    const score = first?.categories?.[0]?.score
    record(
      'confidence score is reported',
      typeof score === 'number' && score > 0 && score <= 1,
      typeof score === 'number' ? `${(score * 100).toFixed(1)}%` : 'none',
    )
    record(
      'keypoints are reported and normalized',
      (first?.keypoints?.length ?? 0) === 6 &&
        first.keypoints.every((k) => k.x >= 0 && k.x <= 1 && k.y >= 0 && k.y <= 1),
      `${first?.keypoints?.length ?? 0} keypoints`,
    )

    // ---- 3. negative control: no faces must be invented -------------------
    const none = detectOn(engine, blankFrame())
    record('reports no faces in a face-free frame', none.length === 0, `${none.length} detection(s)`)

    // ---- 4. multi-face -----------------------------------------------------
    const multiCanvas = composeFaces(portrait, 3)
    const multi = detectOn(engine, multiCanvas)
    record('detects three faces at once', multi.length === 3, `${multi.length} detection(s)`)

    const observations = toObservations(multi, multiCanvas.width, multiCanvas.height, false)
    record(
      'observations are normalized to [0,1]',
      observations.length === 3 &&
        observations.every((o) => o.box.x >= 0 && o.box.x + o.box.w <= 1.0001 && o.box.w > 0),
      observations.map((o) => `x=${o.box.x.toFixed(3)} w=${o.box.w.toFixed(3)}`).join('  ') || 'none',
    )

    // ---- 5. tracking identity across real frames ---------------------------
    const tracker = new FaceTracker()
    tracker.update(observations, performance.now())
    const initialIds = tracker.getTracks().map((t) => t.id)
    record(
      'assigns one distinct id per face',
      initialIds.length === 3 && new Set(initialIds).size === 3,
      tracker.getTracks().map((t) => t.label).join(', ') || 'no tracks',
    )

    // Drift each face a few pixels per frame and re-detect for real.
    for (let frame = 1; frame <= 12; frame++) {
      const drifted = composeFaces(portrait, 3, [frame * 3, -frame * 2, frame])
      const obs = toObservations(detectOn(engine, drifted), drifted.width, drifted.height, false)
      tracker.update(obs, performance.now() + frame * 40)
      animateTracks(tracker.getTracks(), 40)
    }
    const finalIds = tracker.getTracks().map((t) => t.id)
    record(
      'ids survive 12 frames of movement',
      finalIds.length === 3 && initialIds.every((id) => finalIds.includes(id)),
      `before=[${initialIds.join(',')}] after=[${finalIds.join(',')}]`,
    )

    // ---- 6. a face leaving must not hand its id to anyone else -------------
    const twoCanvas = composeFaces(portrait, 2)
    for (let frame = 0; frame < 20; frame++) {
      const obs = toObservations(detectOn(engine, twoCanvas), twoCanvas.width, twoCanvas.height, false)
      tracker.update(obs, performance.now() + 1000 + frame * 40)
    }
    const afterLeave = tracker.getTracks().map((t) => t.id)
    record(
      'a face leaving the frame drops only its own id',
      afterLeave.length === 2 && afterLeave.every((id) => finalIds.includes(id)),
      `before=[${finalIds.join(',')}] after=[${afterLeave.join(',')}]`,
    )

    // ---- 7. overlay alignment + HUD rendering ------------------------------
    const canvas = root.querySelector('#selftest-canvas') as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    const fit = computeFitRect(
      multiCanvas.width,
      multiCanvas.height,
      canvas.width,
      canvas.height,
      'contain',
    )

    const showTracker = new FaceTracker()
    const showObs = toObservations(
      detectOn(engine, multiCanvas),
      multiCanvas.width,
      multiCanvas.height,
      false,
    )
    showTracker.update(showObs, 0)
    const tracks = showTracker.getTracks()
    // Settle the lock-on and fade-in animations before drawing.
    for (let i = 0; i < 40; i++) animateTracks(tracks, 16)

    ctx.fillStyle = '#02040a'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(multiCanvas, fit.x, fit.y, fit.width, fit.height)
    drawViewportFrame(ctx, fit, performance.now(), tracks.length, true)
    for (const track of tracks) drawFaceHud(ctx, track, fit, performance.now())

    const drawn = tracks.map((t) => normRectToPixels(t.box, fit))
    record(
      'overlay boxes map inside the fitted image',
      drawn.length === 3 &&
        drawn.every(
          (r) =>
            r.x >= fit.x - 1 &&
            r.y >= fit.y - 1 &&
            r.x + r.w <= fit.x + fit.width + 1 &&
            r.y + r.h <= fit.y + fit.height + 1,
        ),
      drawn
        .map((r) => `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)}`)
        .join('  ') || 'nothing drawn',
    )

    const thirds = drawn
      .map((r) => Math.floor(((r.x + r.w / 2 - fit.x) / fit.width) * SLOTS))
      .sort((a, b) => a - b)
    record(
      'each overlay sits on its own face',
      thirds.join(',') === '0,1,2',
      `tile indices = [${thirds.join(',')}]`,
    )

    // ---- 8. resize invariance ---------------------------------------------
    if (tracks.length > 0) {
      const wide = computeFitRect(multiCanvas.width, multiCanvas.height, 1900, 700, 'contain')
      const narrow = computeFitRect(multiCanvas.width, multiCanvas.height, 520, 900, 'contain')
      const a = normRectToPixels(tracks[0].box, wide)
      const b = normRectToPixels(tracks[0].box, narrow)
      const relA = (a.x - wide.x) / wide.width
      const relB = (b.x - narrow.x) / narrow.width
      record(
        'overlay stays aligned when the view is resized',
        Math.abs(relA - relB) < 1e-9,
        `relative x: ${relA.toFixed(9)} vs ${relB.toFixed(9)}`,
      )
    }

    // ---- 9. teardown -------------------------------------------------------
    engine.close()
    let closedCleanly = true
    try {
      engine.detect(multiCanvas, ++timestamp)
    } catch {
      closedCleanly = false
    }
    record('detector closes without throwing', closedCleanly, 'close() then detect() is a no-op')
    engine = null
  } catch (err) {
    record('self test completed', false, err instanceof Error ? err.message : String(err))
    engine?.close()
  }

  paint()
  const passed = checks.filter((c) => c.pass).length
  const summary = `${passed}/${checks.length} checks passed`
  console.log(`[selftest] ${summary}`)
  ;(window as unknown as Record<string, unknown>).__SELFTEST__ = {
    passed: passed === checks.length,
    summary,
    checks,
  }
  const heading = root.querySelector('h1')
  if (heading) heading.textContent = `Face Lock - pipeline self test: ${summary}`
}
