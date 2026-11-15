/**
 * Dependency-free in-memory sliding-window rate limiter.
 *
 * NOTE: each server instance keeps its own bucket — on serverless this stops
 * basic floods per instance, not distributed spam. For stronger protection
 * use an edge WAF or a shared store (Redis/KV).
 */
export interface RateLimiter {
  /** Returns true when `key` has exceeded `max` hits within `windowMs`. */
  isLimited(key: string, now?: number): boolean;
}

export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, max, maxKeys = 10_000 } = options;
  const hits = new Map<string, number[]>();
  return {
    isLimited(key: string, now: number = Date.now()): boolean {
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(key, recent);
        return true;
      }
      recent.push(now);
      hits.set(key, recent);
      // Bound memory when many distinct keys arrive.
      if (hits.size > maxKeys) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      return false;
    },
  };
}
