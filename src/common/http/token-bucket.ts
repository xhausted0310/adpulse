import { defaultSleep } from './retry';

/**
 * In-process token bucket. Each platform client owns one so we stay under the
 * documented request rate instead of waiting to be throttled.
 * For multi-replica deployments the Redis-backed limiter should be used instead
 * (see RedisRateLimiter).
 */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {
    this.tokens = capacity;
    this.lastRefill = now();
  }

  private refill(): void {
    const now = this.now();
    const elapsed = (now - this.lastRefill) / 1000;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
      this.lastRefill = now;
    }
  }

  tryTake(): boolean {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  /** Waits until a token is available, then consumes it. */
  async take(): Promise<void> {
    while (!this.tryTake()) {
      const missing = 1 - this.tokens;
      await this.sleep(Math.ceil((missing / this.refillPerSecond) * 1000));
    }
  }

  /** Called when the server tells us to back off — empties the bucket. */
  drain(): void {
    this.tokens = 0;
    this.lastRefill = this.now();
  }
}
