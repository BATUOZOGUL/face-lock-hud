import { useCallback, useEffect, useMemo, useState } from 'react'
import { CameraView } from './camera/CameraView'
import { useCamera } from './camera/useCamera'
import { Diagnostics } from './diagnostics/Diagnostics'
import { useFaceDetection } from './detection/useFaceDetection'
import { HudStore } from './engine/store'
import { TrackingHUD } from './overlay/TrackingHUD'
import { StatusOverlay, type StatusView } from './ui/StatusOverlay'

export default function App() {
  // One store instance for the lifetime of the screen: the seam the detection
  // loop writes to and the overlay + diagnostics read from.
  const [store] = useState(() => new HudStore())

  const [powered, setPowered] = useState(true)
  const [detectorEpoch, setDetectorEpoch] = useState(0)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)

  const camera = useCamera(powered)
  const detection = useFaceDetection({
    video,
    active: camera.phase === 'active',
    mirrored: camera.mirrored,
    store,
    epoch: detectorEpoch,
  })

  useEffect(() => {
    store.setCamera(camera.phase)
  }, [camera.phase, store])

  const retryDetector = useCallback(() => setDetectorEpoch((n) => n + 1), [])
  const togglePower = useCallback(() => setPowered((on) => !on), [])

  const status = useMemo<StatusView | null>(() => {
    if (!powered) {
      return {
        tone: 'info',
        title: 'Camera offline',
        detail: 'The video stream and the detector have been released.',
        action: { label: 'Activate camera', onClick: togglePower },
      }
    }
    if (camera.phase === 'starting') {
      return {
        tone: 'info',
        title: 'Requesting camera access',
        detail: 'Approve the browser permission prompt to start the live feed.',
        busy: true,
      }
    }
    if (camera.fault) {
      return {
        tone: 'error',
        title: camera.fault.title,
        detail: camera.fault.detail,
        hint: camera.fault.hint,
        action: { label: 'Retry', onClick: camera.retry },
      }
    }
    if (detection.status === 'loading') {
      return {
        tone: 'info',
        title: 'Loading face detector',
        detail: 'Initialising the MediaPipe vision runtime and the BlazeFace model.',
        busy: true,
      }
    }
    if (detection.status === 'error') {
      return {
        tone: 'error',
        title: 'Face detector unavailable',
        detail: detection.error ?? 'The detection task could not be created.',
        hint: 'Check the browser console for details, then retry.',
        action: { label: 'Reload detector', onClick: retryDetector },
      }
    }
    return null
  }, [powered, camera.phase, camera.fault, camera.retry, detection.status, detection.error, retryDetector, togglePower])

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <h1 className="brand-title">FACE LOCK</h1>
            <p className="brand-subtitle">Real-time multi-face tracking HUD</p>
          </div>
        </div>
        <div className="controls">
          {camera.canSwitch && camera.phase === 'active' && (
            <button type="button" className="button ghost" onClick={camera.switchCamera}>
              Switch camera
            </button>
          )}
          <button type="button" className="button ghost" onClick={togglePower}>
            {powered ? 'Standby' : 'Activate'}
          </button>
        </div>
      </header>

      <main className="stage">
        <div className="viewport">
          {powered && (
            <CameraView stream={camera.stream} mirrored={camera.mirrored} onVideoElement={setVideo} />
          )}
          <TrackingHUD video={video} store={store} detectorReady={detection.status === 'active'} />
          <Diagnostics store={store} />
          {status && <StatusOverlay view={status} />}
        </div>
      </main>

      <footer className="footer">
        <span>MediaPipe Tasks Vision · BlazeFace short-range</span>
        <span className="footer-note">Detection runs entirely on-device. No images leave the browser.</span>
      </footer>
    </div>
  )
}
