import { useEffect, useRef } from 'react'
import { DIAGNOSTICS_INTERVAL_MS, VIDEO_FIT } from '../config'
import { animateTracks } from '../detection/smoothing'
import { FRAME_ORDER, frameLoop } from '../engine/frameLoop'
import type { HudStore } from '../engine/store'
import { computeFitRect } from '../geometry/viewport'
import { drawFaceHud, drawViewportFrame } from './drawHud'

interface Props {
  video: HTMLVideoElement | null
  store: HudStore
  detectorReady: boolean
}

/**
 * Canvas host for the Face Lock overlay.
 *
 * This component renders exactly once per prop change; everything animated
 * happens inside the frame-loop callback, straight onto the canvas. React never
 * sees a bounding box, so there is no re-render per detection.
 */
export function TrackingHUD({ video, store, detectorReady }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const readyRef = useRef(detectorReady)
  useEffect(() => {
    readyRef.current = detectorReady
  }, [detectorReady])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let cssWidth = 0
    let cssHeight = 0
    let dpr = 0
    let lastResolution = ''
    let diagnosticsAt = 0

    // The backing store is resized only when it actually changes: assigning
    // canvas.width every frame would reallocate and clear it.
    const applySize = (w: number, h: number, nextDpr: number) => {
      if (w === cssWidth && h === cssHeight && nextDpr === dpr) return
      cssWidth = w
      cssHeight = h
      dpr = nextDpr
      canvas.width = Math.max(Math.round(w * dpr), 1)
      canvas.height = Math.max(Math.round(h * dpr), 1)
    }

    const currentDpr = () => Math.min(window.devicePixelRatio || 1, 2)

    const initial = canvas.getBoundingClientRect()
    applySize(Math.round(initial.width), Math.round(initial.height), currentDpr())

    // Sizes come from the observer's contentRect, so the render loop never
    // calls getBoundingClientRect and never forces a layout.
    const observer = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1].contentRect
      applySize(Math.round(rect.width), Math.round(rect.height), currentDpr())
    })
    observer.observe(canvas)

    // With no camera there is nothing to animate: clear once and keep the
    // frame loop idle rather than burning a rAF on empty frames.
    if (!video) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cssWidth, cssHeight)
      return () => observer.disconnect()
    }

    const unsubscribe = frameLoop.subscribe((now, dt) => {
      // Reading devicePixelRatio is free; it changes when the window moves to
      // a different display or the user zooms.
      const dprNow = currentDpr()
      if (dprNow !== dpr) applySize(cssWidth, cssHeight, dprNow)

      store.renderMeter.tick(now)

      // Advance smoothing/lock/fade envelopes at display rate, independently of
      // the slower detection cadence - this is what removes the jitter.
      animateTracks(store.tracks, dt)

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, cssWidth, cssHeight)

      if (video && video.videoWidth > 0 && video.videoHeight > 0 && cssWidth > 0) {
        const resolution = `${video.videoWidth}x${video.videoHeight}`
        if (resolution !== lastResolution) {
          lastResolution = resolution
          store.setResolution(video.videoWidth, video.videoHeight)
        }

        // Same fit maths the <video> element applies, so the overlay tracks the
        // image through every window resize.
        const fit = computeFitRect(
          video.videoWidth,
          video.videoHeight,
          cssWidth,
          cssHeight,
          VIDEO_FIT,
        )

        let visible = 0
        for (const track of store.tracks) if (track.state !== 'lost') visible++
        drawViewportFrame(ctx, fit, now, visible, readyRef.current)
        for (const track of store.tracks) drawFaceHud(ctx, track, fit, now)
      }

      if (now - diagnosticsAt >= DIAGNOSTICS_INTERVAL_MS) {
        diagnosticsAt = now
        store.sampleRates(now)
        store.flush()
      }
    }, FRAME_ORDER.render)

    return () => {
      unsubscribe()
      observer.disconnect()
    }
  }, [video, store])

  return <canvas ref={canvasRef} className="hud-canvas" aria-hidden="true" />
}
