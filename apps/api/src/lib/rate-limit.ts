type RateLimitStoreEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
};

const store = new Map<string, RateLimitStoreEntry>();
const MAX_RATE_LIMIT_KEYS = 5_000;

/** Clears in-memory counters — for tests only. */
export function resetRateLimitStore() {
  store.clear();
}

function cleanupExpiredEntries(now: number) {
  if (store.size < 1_000) return;
  for (const [key, value] of store.entries()) {
    if (value.resetAt <= now) store.delete(key);
  }
}

export function consumeRateLimit(
  key: string,
  windowMs: number,
  maxRequests: number,
): RateLimitDecision {
  const now = Date.now();
  cleanupExpiredEntries(now);
  const existing = store.get(key);

  if (!existing || existing.resetAt <= now) {
    if (!existing && store.size >= MAX_RATE_LIMIT_KEYS) {
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  existing.count += 1;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((existing.resetAt - now) / 1000),
  );
  if (existing.count > maxRequests) {
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}
