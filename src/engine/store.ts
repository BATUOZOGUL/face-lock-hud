import { AverageMeter, RateMeter } from '../diagnostics/meters'
import type { TrackedFace } from '../detection/types'

export type CameraStatus = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable' | 'error'
export type DetectorStatus = 'idle' | 'loading' | 'active' | 'error'

/** The slow, React-visible projection of the engine state. */
export interface Diagnostics {
  camera: CameraStatus
  detector: DetectorStatus
  faces: number
  renderFps: number
  detectHz: number
  inferenceMs: number
  resolution: string | null
  delegate: string | null
  assetSource: string | null
}

const EMPTY: Diagnostics = {
  camera: 'idle',
  detector: 'idle',
  faces: 0,
  renderFps: 0,
  detectHz: 0,
  inferenceMs: 0,
  resolution: null,
  delegate: null,
  assetSource: null,
}

/**
 * The seam between the two loops.
 *
 * The detection loop and the canvas render loop both read and write this object
 * directly, every frame, without touching React. React only subscribes to
 * `Diagnostics`, which is republished a few times a second and only when a
 * displayed value actually changed - so a moving face costs zero re-renders.
 */
export class HudStore {
  /** Live tracks, owned by the tracker, drawn by the overlay. */
  tracks: TrackedFace[] = []

  readonly renderMeter = new RateMeter()
  readonly detectMeter = new RateMeter()
  readonly inferenceMeter = new AverageMeter()

  private snapshot: Diagnostics = EMPTY
  private pending: Diagnostics = EMPTY
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): Diagnostics => this.snapshot

  private patch(next: Partial<Diagnostics>): void {
    this.pending = { ...this.pending, ...next }
  }

  setCamera(camera: CameraStatus): void {
    this.patch({ camera })
    if (camera !== 'active') {
      this.patch({ resolution: null })
      this.renderMeter.reset()
    }
    this.flush()
  }

  setDetector(detector: DetectorStatus, info?: { delegate: string; assetSource: string }): void {
    this.patch({
      detector,
      delegate: info?.delegate ?? (detector === 'active' ? this.pending.delegate : null),
      assetSource: info?.assetSource ?? (detector === 'active' ? this.pending.assetSource : null),
    })
    if (detector !== 'active') {
      this.detectMeter.reset()
      this.inferenceMeter.reset()
    }
    this.flush()
  }

  setResolution(width: number, height: number): void {
    this.patch({ resolution: width > 0 && height > 0 ? `${width}x${height}` : null })
    this.flush()
  }

  setFaces(faces: number): void {
    this.patch({ faces })
  }

  clearTracks(): void {
    this.tracks = []
    this.patch({ faces: 0 })
    this.flush()
  }

  /** Called from the render loop timer; rounds values so tiny drift is not a render. */
  sampleRates(nowMs: number): void {
    this.patch({
      renderFps: Math.round(this.renderMeter.rate(nowMs)),
      detectHz: Math.round(this.detectMeter.rate(nowMs)),
      inferenceMs: Math.round(this.inferenceMeter.get() * 10) / 10,
    })
  }

  /** Publishes `pending` if anything changed. Cheap enough to call often. */
  flush(): void {
    const a = this.snapshot
    const b = this.pending
    if (
      a.camera === b.camera &&
      a.detector === b.detector &&
      a.faces === b.faces &&
      a.renderFps === b.renderFps &&
      a.detectHz === b.detectHz &&
      a.inferenceMs === b.inferenceMs &&
      a.resolution === b.resolution &&
      a.delegate === b.delegate &&
      a.assetSource === b.assetSource
    ) {
      return
    }
    this.snapshot = b
    for (const listener of this.listeners) listener()
  }
}
