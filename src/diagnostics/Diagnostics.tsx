import { useSyncExternalStore } from 'react'
import type { CameraStatus, DetectorStatus, HudStore } from '../engine/store'

type Tone = 'ok' | 'warn' | 'bad' | 'idle'

const CAMERA_LABEL: Record<CameraStatus, [string, Tone]> = {
  idle: ['STANDBY', 'idle'],
  starting: ['STARTING', 'warn'],
  active: ['ACTIVE', 'ok'],
  denied: ['DENIED', 'bad'],
  unavailable: ['NO DEVICE', 'bad'],
  error: ['ERROR', 'bad'],
}

const DETECTOR_LABEL: Record<DetectorStatus, [string, Tone]> = {
  idle: ['STANDBY', 'idle'],
  loading: ['LOADING', 'warn'],
  active: ['ACTIVE', 'ok'],
  error: ['ERROR', 'bad'],
}

function Field({ name, value, tone }: { name: string; value: string; tone: Tone }) {
  return (
    <div className="diag-field">
      <span className="diag-key">{name}</span>
      <span className={`diag-value tone-${tone}`}>{value}</span>
    </div>
  )
}

/**
 * The only part of the UI React re-renders while the camera runs, and it is
 * driven by a snapshot the store publishes a few times a second - and only when
 * a displayed value actually changed.
 */
export function Diagnostics({ store }: { store: HudStore }) {
  const d = useSyncExternalStore(store.subscribe, store.getSnapshot)

  const [cameraText, cameraTone] = CAMERA_LABEL[d.camera]
  const [detectorText, detectorTone] = DETECTOR_LABEL[d.detector]
  const fpsTone: Tone = d.camera !== 'active' ? 'idle' : d.renderFps >= 45 ? 'ok' : d.renderFps >= 24 ? 'warn' : 'bad'

  const meta = [
    d.resolution,
    d.delegate,
    d.detectHz > 0 ? `${d.detectHz}Hz DET` : null,
    d.inferenceMs > 0 ? `${d.inferenceMs.toFixed(1)}ms` : null,
    d.assetSource === 'cdn' ? 'CDN ASSETS' : null,
  ].filter((v): v is string => Boolean(v))

  return (
    <div className="diagnostics" role="status" aria-live="polite">
      <div className="diag-grid">
        <Field name="CAMERA" value={cameraText} tone={cameraTone} />
        <Field name="FPS" value={d.camera === 'active' ? String(d.renderFps) : '--'} tone={fpsTone} />
        <Field name="FACES" value={String(d.faces)} tone={d.faces > 0 ? 'ok' : 'idle'} />
        <Field name="DETECTOR" value={detectorText} tone={detectorTone} />
      </div>
      {meta.length > 0 && <div className="diag-meta">{meta.join('  ·  ')}</div>}
    </div>
  )
}
