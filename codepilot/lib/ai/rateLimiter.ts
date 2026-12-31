/**
 * Sliding-window rate limiter (50 requests / 60 s), shared by server and client.
 *
 * The module has no server-only imports so the browser can instantiate its own
 * window (to grey out the send button early); the server keeps the authoritative
 * copy because it also sees classifier calls and requests from other tabs.
 */
export const RATE_LIMIT = 50;
export const RATE_WINDOW_MS = 60_000;

export interface RateLimitStatus {
  count: number;
  limit: number;
  remaining: number;
  /** Milliseconds until the oldest request leaves the window; 0 when below the limit. */
  retryAfterMs: number;
  resetAt: number | null;
}

export class SlidingWindowRateLimiter {
  private timestamps: number[] = [];

  constructor(
    readonly limit = RATE_LIMIT,
    readonly windowMs = RATE_WINDOW_MS,
  ) {}

  private prune(now: number) {
    const cutoff = now - this.windowMs;
    while (this.timestamps.length && this.timestamps[0] <= cutoff) this.timestamps.shift();
  }

  tryAcquire(now = Date.now()): boolean {
    this.prune(now);
    if (this.timestamps.length >= this.limit) return false;
    this.timestamps.push(now);
    return true;
  }

  peek(now = Date.now()): RateLimitStatus {
    this.prune(now);
    const count = this.timestamps.length;
    const oldest = this.timestamps[0];
    return {
      count,
      limit: this.limit,
      remaining: Math.max(0, this.limit - count),
      retryAfterMs: count >= this.limit ? Math.max(0, oldest + this.windowMs - now) : 0,
      resetAt: oldest !== undefined ? oldest + this.windowMs : null,
    };
  }

  reset() {
    this.timestamps = [];
  }
}

export function createRateLimiter(limit = RATE_LIMIT, windowMs = RATE_WINDOW_MS) {
  return new SlidingWindowRateLimiter(limit, windowMs);
}

const globalRef = globalThis as unknown as { __codepilotRateLimiter?: SlidingWindowRateLimiter };

/** In-process limiter for the server. Fine for a single instance (documented limitation). */
export function getServerRateLimiter() {
  return (globalRef.__codepilotRateLimiter ??= new SlidingWindowRateLimiter());
}

export function getRateLimitStatus(): RateLimitStatus {
  return getServerRateLimiter().peek();
}
