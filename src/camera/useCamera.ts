import { useCallback, useEffect, useRef, useState } from 'react'
import { CAMERA_CONSTRAINTS } from '../config'

export type CameraPhase = 'idle' | 'starting' | 'active' | 'denied' | 'unavailable' | 'error'

export interface CameraFault {
  phase: Exclude<CameraPhase, 'idle' | 'starting' | 'active'>
  title: string
  detail: string
  hint?: string
}

export interface CameraController {
  phase: CameraPhase
  stream: MediaStream | null
  fault: CameraFault | null
  /** True for a front/selfie camera, where the preview should be flipped. */
  mirrored: boolean
  /** More than one video input exists, so switching makes sense. */
  canSwitch: boolean
  retry: () => void
  switchCamera: () => void
}

/** Outcome of one acquisition attempt, tagged with the request that produced it. */
interface Attempt {
  key: string
  stream: MediaStream | null
  fault: CameraFault | null
}

const PENDING: Attempt = { key: '', stream: null, fault: null }

function describe(err: unknown): CameraFault {
  const name = err instanceof DOMException ? err.name : ''
  const message = err instanceof Error ? err.message : String(err)

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return {
        phase: 'denied',
        title: 'Camera permission denied',
        detail: 'The browser blocked access to the camera for this page.',
        hint: 'Allow camera access from the icon in the address bar, then press Retry.',
      }
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return {
        phase: 'unavailable',
        title: 'No camera found',
        detail: 'No video input device is connected to this machine.',
        hint: 'Connect a webcam and press Retry.',
      }
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        phase: 'error',
        title: 'Camera unavailable',
        detail: 'The camera is already in use by another application.',
        hint: 'Close any other app using the webcam, then press Retry.',
      }
    default:
      return {
        phase: 'error',
        title: 'Could not start the camera',
        detail: message || 'Unknown media device error.',
        hint: 'Press Retry to try again.',
      }
  }
}

function stopStream(stream: MediaStream | null): void {
  if (!stream) return
  for (const track of stream.getTracks()) track.stop()
}

/**
 * Owns the MediaStream lifecycle: permission, device selection and teardown.
 *
 * Each acquisition is tagged with the request key that started it, so a result
 * that lands after the user switched camera, retried or hit Standby is simply
 * ignored - and `phase` is derived rather than stored, which makes states like
 * "active but no stream" unrepresentable.
 */
export function useCamera(enabled: boolean): CameraController {
  const [attemptCount, setAttemptCount] = useState(0)
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [result, setResult] = useState<Attempt>(PENDING)
  const [mirrored, setMirrored] = useState(true)
  const [canSwitch, setCanSwitch] = useState(false)

  const requestKey = `${enabled ? 'on' : 'off'}:${attemptCount}:${deviceId ?? 'default'}`
  const current = result.key === requestKey ? result : PENDING

  // Latest live stream, for switchCamera's "which device am I on?" lookup.
  const activeStream = useRef<MediaStream | null>(null)

  useEffect(() => {
    if (!enabled) return

    let cancelled = false
    let acquired: MediaStream | null = null

    const settle = (attempt: Omit<Attempt, 'key'>) => {
      if (cancelled) return false
      setResult({ key: requestKey, ...attempt })
      return true
    }

    const run = async () => {
      if (!window.isSecureContext) {
        settle({
          stream: null,
          fault: describe(
            new DOMException(
              'getUserMedia needs a secure context. Open the app on http://localhost or over https.',
              'SecurityError',
            ),
          ),
        })
        return
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        settle({
          stream: null,
          fault: describe(
            new DOMException('This browser exposes no navigator.mediaDevices.', 'NotFoundError'),
          ),
        })
        return
      }

      // Surfaces an already-blocked permission without a pointless prompt.
      try {
        const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
        if (cancelled) return
        if (status.state === 'denied') {
          settle({
            stream: null,
            fault: describe(new DOMException('Camera permission is blocked.', 'NotAllowedError')),
          })
          return
        }
      } catch {
        // Permissions API, or the camera descriptor, is unsupported - just ask.
      }

      const constraints: MediaTrackConstraints = deviceId
        ? { ...CAMERA_CONSTRAINTS, facingMode: undefined, deviceId: { exact: deviceId } }
        : { ...CAMERA_CONSTRAINTS }

      let media: MediaStream
      try {
        media = await navigator.mediaDevices.getUserMedia({ video: constraints, audio: false })
      } catch (err) {
        if (!deviceId) {
          settle({ stream: null, fault: describe(err) })
          return
        }
        // A pinned deviceId can disappear (unplugged): fall back to any camera.
        try {
          media = await navigator.mediaDevices.getUserMedia({
            video: { ...CAMERA_CONSTRAINTS },
            audio: false,
          })
        } catch (fallbackErr) {
          settle({ stream: null, fault: describe(fallbackErr) })
          return
        }
      }

      if (cancelled) {
        stopStream(media)
        return
      }
      acquired = media
      activeStream.current = media

      const track = media.getVideoTracks()[0]
      setMirrored(track?.getSettings().facingMode !== 'environment')
      settle({ stream: media, fault: null })

      track?.addEventListener('ended', () => {
        settle({
          stream: null,
          fault: {
            phase: 'error',
            title: 'Camera disconnected',
            detail: 'The video track ended unexpectedly.',
            hint: 'Reconnect the device and press Retry.',
          },
        })
      })

      // Device labels only populate once permission has been granted.
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        if (!cancelled) setCanSwitch(devices.filter((d) => d.kind === 'videoinput').length > 1)
      } catch {
        // enumerateDevices is best-effort; the switch control just stays hidden.
      }
    }

    void run()

    return () => {
      cancelled = true
      stopStream(acquired)
      if (activeStream.current === acquired) activeStream.current = null
    }
    // requestKey is derived from exactly these three values.
  }, [enabled, attemptCount, deviceId, requestKey])

  const retry = useCallback(() => setAttemptCount((n) => n + 1), [])

  const switchCamera = useCallback(() => {
    void (async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices()
        const cams = devices.filter((d) => d.kind === 'videoinput' && d.deviceId)
        if (cams.length < 2) return
        const active = activeStream.current?.getVideoTracks()[0]?.getSettings().deviceId
        const index = cams.findIndex((d) => d.deviceId === active)
        setDeviceId(cams[(index + 1) % cams.length].deviceId)
      } catch {
        // Ignore - the switch control simply does nothing.
      }
    })()
  }, [])

  const phase: CameraPhase = !enabled
    ? 'idle'
    : current.fault
      ? current.fault.phase
      : current.stream
        ? 'active'
        : 'starting'

  return {
    phase,
    stream: current.stream,
    fault: current.fault,
    mirrored,
    canSwitch,
    retry,
    switchCamera,
  }
}
