/**
 * Token Bucket Rate Limiter
 * Implements rate limiting using the token bucket algorithm
 */
export class RateLimiter {
  private reservedWrites = 0
  private readonly wakeups = new Set<() => void>()
  /** A cancelled write can make tokens usable before the refill timer fires. */
  onRelease = (wake: () => void) => {
    this.wakeups.add(wake)
    return () => {
      this.wakeups.delete(wake)
    }
  }

  private tokens: number
  private lastRefill: number
  private readonly capacity: number
  private readonly refillRate: number // tokens per millisecond
  private readonly minInterval: number // minimum interval between requests in ms

  /**
   * Create a rate limiter
   * @param requestsPerMinute Maximum requests per minute
   * @param burst Maximum burst size (token bucket capacity)
   */
  constructor(requestsPerMinute: number, burst: number) {
    if (!Number.isFinite(requestsPerMinute) || requestsPerMinute <= 0) {
      throw new Error("RateLimiter: requestsPerMinute must be > 0")
    }
    if (!Number.isFinite(burst) || burst < 1) {
      throw new Error("RateLimiter: burst must be >= 1")
    }
    this.capacity = Math.floor(burst)
    this.tokens = this.capacity
    this.refillRate = requestsPerMinute / 60000 // tokens per ms
    this.lastRefill = Date.now()
    this.minInterval = Math.max(1, Math.floor(60000 / requestsPerMinute)) // ms
  }

  /**
   * Refill tokens based on elapsed time
   */
  private refill(): void {
    const now = Date.now()
    const elapsed = now - this.lastRefill
    const tokensToAdd = elapsed * this.refillRate

    if (tokensToAdd > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + tokensToAdd)
      this.lastRefill = now
    }
  }

  /** Remaining wait for joint admission with the origin bucket. */
  delayMs() {
    return this.delayFor(this.reservedWrites + 1)
  }

  private delayFor(count: number) {
    this.refill()
    return Math.max(0, Math.ceil((count - this.tokens) / this.refillRate))
  }

  /**
   * Wait before the detail read when the burst can fit both requests. Keep the
   * next token for its write, charging each request only at actual admission.
   * With burst one the write still waits a full interval after the read.
   */
  beginReadWrite() {
    let held = false
    const release = () => {
      if (!held) return
      this.reservedWrites--
      held = false
      for (const wake of this.wakeups) wake()
    }
    const readDelay = () =>
      this.delayFor(
        this.reservedWrites - Number(held) + Math.min(2, this.capacity),
      )
    return {
      read: {
        onRelease: this.onRelease,
        delayMs: readDelay,
        tryAcquire: () => {
          if (readDelay() > 0) return false
          this.tokens--
          if (!held) this.reservedWrites++
          held = true
          return true
        },
      },
      write: {
        onRelease: this.onRelease,
        delayMs: () => (held ? this.delayFor(1) : this.delayMs()),
        tryAcquire: () => {
          if (!held) return this.tryAcquire()
          if (this.delayFor(1) > 0) return false
          this.tokens--
          this.reservedWrites--
          held = false
          return true
        },
      },
      release,
    }
  }

  /**
   * Acquire a token, waiting if necessary
   * @returns Promise that resolves when a token is acquired
   */
  async acquire(): Promise<void> {
    if (this.tryAcquire()) return
    const waitTime = Math.max(this.delayMs(), this.minInterval)

    await new Promise((resolve) => setTimeout(resolve, waitTime))

    // Try again after waiting
    return this.acquire()
  }

  /**
   * Try to acquire a token without waiting
   * @returns true if token was acquired, false otherwise
   */
  tryAcquire(): boolean {
    this.refill()

    if (this.tokens >= this.reservedWrites + 1) {
      this.tokens -= 1
      return true
    }

    return false
  }

  /**
   * Get current token count
   */
  getTokens(): number {
    this.refill()
    return this.tokens
  }

  /**
   * Reset the rate limiter
   */
  reset(): void {
    this.tokens = this.capacity
    this.lastRefill = Date.now()
  }
}
