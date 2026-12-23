import { errorResponse } from "./errors";

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Best-effort in-memory per-IP sliding-ish window limiter for M2.
 *
 * Limitation: state is per Worker isolate and not shared across the edge;
 * use a D1/KV-backed limiter before production scale.
 */
const buckets = new Map<string, RateBucket>();

export function clientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number,
  nowMs = Date.now(),
): Response | null {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= nowMs) {
    buckets.set(key, { count: 1, resetAt: nowMs + windowMs });
    return null;
  }
  if (bucket.count >= maxAttempts) {
    return errorResponse("Too many requests", "RATE_LIMITED", 429);
  }
  bucket.count += 1;
  return null;
}

/** Clears in-memory buckets; used by tests to isolate rate-limit state. */
export function resetRateLimits(): void {
  buckets.clear();
}

/** Login limiter: 5 attempts per 15 minutes per IP (SECURITY_MODEL.md). */
export function loginRateLimit(request: Request): Response | null {
  return checkRateLimit(`login:${clientIp(request)}`, 5, 15 * 60 * 1000);
}
