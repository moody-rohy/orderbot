/**
 * Fixed-window counter kept in this server instance's memory. Best effort: Vercel runs several
 * instances and recycles them, so a determined sender can get more through. It stops one script
 * hammering the public web chat, which is the realistic abuse, without a database round trip.
 */
export class RateLimiter {
  private hits = new Map<string, { windowStart: number; count: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  /** Counts one hit for `key`; false when it is over the limit for the current window. */
  allow(key: string, now = Date.now()): boolean {
    const entry = this.hits.get(key);
    if (!entry || now - entry.windowStart >= this.windowMs) {
      if (this.hits.size >= this.maxKeys) this.prune(now);
      this.hits.set(key, { windowStart: now, count: 1 });
      return true;
    }
    entry.count++;
    return entry.count <= this.limit;
  }

  private prune(now: number) {
    for (const [key, e] of this.hits) if (now - e.windowStart >= this.windowMs) this.hits.delete(key);
    // Still full (a flood of distinct keys): start over rather than grow without bound.
    if (this.hits.size >= this.maxKeys) this.hits.clear();
  }
}
