import { useEffect, useRef, useState } from 'react'
import { DETECTION_INTERVAL_MS } from '../config'
import { FRAME_ORDER, frameLoop } from '../engine/frameLoop'
import type { HudStore } from '../engine/store'
import { createFaceDetectorEngine, type FaceDetectorEngine } from './faceDetector'
import { toObservations } from './observations'
import { FaceTracker } from './tracker'

export interface FaceDetectionState {
  status: 'idle' | 'loading' | 'active' | 'error'
  error: string | null
}

interface Params {
  video: HTMLVideoElement | null
  active: boolean
  mirrored: boolean
  store: HudStore
  /** Bump to tear the detector down and build a fresh one (retry button). */
  epoch?: number
}

/**
 * Drives inference: detector lifecycle, the throttled detection pass and the
 * tracker that turns per-frame detections into identified faces.
 *
 * Nothing in here renders. Results are written into the shared HudStore, which
 * the overlay reads on its own schedule - so a face moving across the frame
 * never triggers a React render.
 */
const IDLE: FaceDetectionState = { status: 'idle', error: null }

export function useFaceDetection({ video, active, mirrored, store, epoch = 0 }: Params): FaceDetectionState {
  const [state, setState] = useState<FaceDetectionState>(IDLE)

  // Read fresh inside the loop without restarting it when the camera flips.
  const mirroredRef = useRef(mirrored)
  useEffect(() => {
    mirroredRef.current = mirrored
  }, [mirrored])

  useEffect(() => {
    if (!video || !active) {
      store.setDetector('idle')
      store.clearTracks()
      return
    }

    let disposed = false
    let engine: FaceDetectorEngine | null = null
    let unsubscribe: (() => void) | null = null

    const tracker = new FaceTracker()
    let lastDetectAt = 0
    let lastMediaTime = -1
    let inFlight = false

    const onFrame = (nowMs: number) => {
      if (disposed || !engine) return
      // Throttle to the configured inference cadence.
      if (nowMs - lastDetectAt < DETECTION_INTERVAL_MS) return
      // Nothing decoded yet, or the element got detached.
      if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) return
      // The camera has not produced a new frame since the last pass.
      if (video.currentTime === lastMediaTime) return
      // detectForVideo is synchronous, but guard against re-entrancy anyway.
      if (inFlight) return

      inFlight = true
      lastDetectAt = nowMs
      lastMediaTime = video.currentTime

      try {
        const started = performance.now()
        const detections = engine.detect(video, started)
        const finished = performance.now()

        store.inferenceMeter.push(finished - started)
        store.detectMeter.tick(finished)

        const observations = toObservations(
          detections,
          video.videoWidth,
          video.videoHeight,
          mirroredRef.current,
        )
        store.tracks = tracker.update(observations, finished)
        store.setFaces(tracker.countVisible())
      } catch (err) {
        console.error('[detector] inference failed:', err)
        if (!disposed) {
          setState({
            status: 'error',
            error: err instanceof Error ? err.message : 'Inference failed.',
          })
          store.setDetector('error')
        }
      } finally {
        inFlight = false
      }
    }

    const boot = async () => {
      setState({ status: 'loading', error: null })
      store.setDetector('loading')
      try {
        const created = await createFaceDetectorEngine()
        if (disposed) {
          created.close()
          return
        }
        engine = created
        setState({ status: 'active', error: null })
        store.setDetector('active', {
          delegate: created.info.delegate,
          assetSource: created.info.assetSource,
        })
        unsubscribe = frameLoop.subscribe(onFrame, FRAME_ORDER.detect)
      } catch (err) {
        if (disposed) return
        console.error('[detector] initialisation failed:', err)
        setState({
          status: 'error',
          error: err instanceof Error ? err.message : 'Could not load the face detector.',
        })
        store.setDetector('error')
      }
    }

    void boot()

    return () => {
      disposed = true
      unsubscribe?.()
      engine?.close()
      engine = null
      tracker.reset()
      store.clearTracks()
      store.setDetector('idle')
    }
  }, [video, active, store, epoch])

  // Derived rather than stored: with no camera there is nothing to report.
  return video && active ? state : IDLE
}
