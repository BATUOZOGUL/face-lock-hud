import { useCallback, useEffect, useRef } from 'react'

interface Props {
  stream: MediaStream | null
  /** Selfie cameras are flipped; the detector is told about it too. */
  mirrored: boolean
  onVideoElement: (element: HTMLVideoElement | null) => void
}

/**
 * The live preview. Nothing but the <video> element and its stream binding -
 * detection and the overlay are layered on top by the parent.
 */
export function CameraView({ stream, mirrored, onVideoElement }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const attach = useCallback(
    (element: HTMLVideoElement | null) => {
      videoRef.current = element
      onVideoElement(element)
    },
    [onVideoElement],
  )

  useEffect(() => {
    const element = videoRef.current
    if (!element) return

    element.srcObject = stream
    if (stream) {
      // Autoplay is permitted because the element is muted; a rejection here is
      // not fatal, the user can still see the first frame.
      void element.play().catch(() => undefined)
    }

    return () => {
      element.pause()
      element.srcObject = null
    }
  }, [stream])

  return (
    <video
      ref={attach}
      className={mirrored ? 'camera-video is-mirrored' : 'camera-video'}
      autoPlay
      playsInline
      muted
    />
  )
}
