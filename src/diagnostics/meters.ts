/** Events per second over a sliding window - used for render FPS and detector Hz. */
export class RateMeter {
  private readonly windowMs: number
  private readonly stamps: number[] = []

  constructor(windowMs = 1000) {
    this.windowMs = windowMs
  }

  tick(nowMs: number): void {
    this.stamps.push(nowMs)
    const cutoff = nowMs - this.windowMs
    while (this.stamps.length > 0 && this.stamps[0] < cutoff) this.stamps.shift()
  }

  /** 0 until at least two samples exist. */
  rate(nowMs: number): number {
    const cutoff = nowMs - this.windowMs
    while (this.stamps.length > 0 && this.stamps[0] < cutoff) this.stamps.shift()
    if (this.stamps.length < 2) return 0
    const span = this.stamps[this.stamps.length - 1] - this.stamps[0]
    return span > 0 ? ((this.stamps.length - 1) * 1000) / span : 0
  }

  reset(): void {
    this.stamps.length = 0
  }
}

/** Exponential moving average, for the per-inference millisecond readout. */
export class AverageMeter {
  private readonly weight: number
  private value: number | null = null

  constructor(weight = 0.15) {
    this.weight = weight
  }

  push(sample: number): void {
    this.value = this.value === null ? sample : this.value + (sample - this.value) * this.weight
  }

  get(): number {
    return this.value ?? 0
  }

  reset(): void {
    this.value = null
  }
}
