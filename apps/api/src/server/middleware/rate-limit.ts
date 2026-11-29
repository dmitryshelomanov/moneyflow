import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { consumeRateLimit } from "../../lib/rate-limit.js";

export {
  consumeRateLimit,
  resetRateLimitStore,
  type RateLimitDecision,
} from "../../lib/rate-limit.js";

type RateLimitOptions = {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  statusCode?: 429;
  message?: string;
  resolveKey?: (c: Parameters<MiddlewareHandler>[0]) => string;
};

export function connectionAddress(c: Context): string {
  try {
    const address = getConnInfo(c).remote.address?.trim();
    if (address) return address;
  } catch {
    // app.request() in tests has no socket. Do not trust X-Forwarded-For.
  }

  return "unknown";
}

function defaultKey(c: Parameters<MiddlewareHandler>[0]) {
  return `${connectionAddress(c)}:${c.req.path}`;
}

export function createRateLimitMiddleware(
  options: RateLimitOptions,
): MiddlewareHandler {
  return async (c, next) => {
    const keyBody = options.resolveKey?.(c) ?? defaultKey(c);
    const decision = consumeRateLimit(
      `${options.keyPrefix}:${keyBody}`,
      options.windowMs,
      options.maxRequests,
    );
    if (!decision.allowed) {
      c.header("Retry-After", String(decision.retryAfterSeconds));
      return c.json(
        { error: options.message ?? "Too many requests" },
        options.statusCode ?? 429,
      );
    }
    await next();
  };
}

export const authRateLimitMiddleware = createRateLimitMiddleware({
  keyPrefix: "auth",
  windowMs: 60_000,
  maxRequests: 10,
  message: "Too many auth requests",
});

export const aiRateLimitMiddleware = createRateLimitMiddleware({
  keyPrefix: "ai",
  windowMs: 60 * 60 * 1000,
  maxRequests: 40,
  message: "Too many AI requests",
  resolveKey: (c) => {
    const telegramId = c.get("user")?.telegramId;
    if (typeof telegramId === "number") return `tg:${telegramId}`;
    return defaultKey(c);
  },
});
