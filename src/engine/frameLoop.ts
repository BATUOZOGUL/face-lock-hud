export type FrameCallback = (nowMs: number, dtMs: number) => void

/** Fixed slots, so inference always runs before the frame it feeds is drawn. */
export const FRAME_ORDER = {
  detect: 0,
  render: 10,
} as const

interface Subscriber {
  fn: FrameCallback
  order: number
}

/**
 * One requestAnimationFrame loop for the whole app.
 *
 * Detection and rendering are separate modules but share this single driver, so
 * it is structurally impossible to end up with two competing detection loops
 * after a hot reload, a re-mount or a camera restart. The loop starts with its
 * first subscriber and stops itself when the last one leaves.
 */
export class FrameLoop {
  private subscribers: Subscriber[] = []
  private handle: number | null = null
  private previous = 0

  subscribe(fn: FrameCallback, order: number): () => void {
    const entry: Subscriber = { fn, order }
    this.subscribers = [...this.subscribers, entry].sort((a, b) => a.order - b.order)
    this.start()
    return () => {
      this.subscribers = this.subscribers.filter((s) => s !== entry)
      if (this.subscribers.length === 0) this.stop()
    }
  }

  get running(): boolean {
    return this.handle !== null
  }

  private start(): void {
    if (this.handle !== null) return
    this.previous = performance.now()
    this.handle = requestAnimationFrame(this.tick)
  }

  private stop(): void {
    if (this.handle === null) return
    cancelAnimationFrame(this.handle)
    this.handle = null
  }

  private tick = (now: number): void => {
    this.handle = requestAnimationFrame(this.tick)
    // Clamped: a backgrounded tab can hand back a multi-second delta, which
    // would make every easing filter jump straight to its target.
    const dt = Math.min(Math.max(now - this.previous, 0), 100)
    this.previous = now
    for (const subscriber of this.subscribers) subscriber.fn(now, dt)
  }
}

export const frameLoop = new FrameLoop()
