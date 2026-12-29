import type { Context } from "hono";

export const MAX_API_BODY_BYTES = 65_536; // 64 KB cap to prevent payload-flood abuse

export interface RateLimitRule {
  bucket: string;
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  bucket: string;
  limit: number;
  remaining: number;
  resetSec: number;
  retryAfterSec: number;
}

export const RATE_LIMIT_RULES = {
  webhookIngest: { bucket: "webhook_ingest", maxRequests: 25, windowMs: 60_000 },
  llmStream: { bucket: "llm_stream", maxRequests: 15, windowMs: 60_000 },
  labProbe: { bucket: "lab_probe", maxRequests: 30, windowMs: 60_000 },
  adminReset: { bucket: "admin_reset", maxRequests: 6, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * Invariant: Sliding-window per-IP rate limiter caps abuse and wallet-drain across repeated runs
 * with zero D1 write amplification (stale buckets pruned automatically).
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxTrackedKeys: number;

  constructor(maxTrackedKeys = 2000) {
    this.maxTrackedKeys = maxTrackedKeys;
  }

  check(
    clientKey: string,
    rule: RateLimitRule,
    nowMs = Date.now()
  ): RateLimitCheckResult {
    const compositeKey = `${rule.bucket}:${clientKey}`;
    const cutoff = nowMs - rule.windowMs;
    const existing = this.hits.get(compositeKey) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= rule.maxRequests) {
      const oldest = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1000, oldest + rule.windowMs - nowMs);
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);
      this.hits.set(compositeKey, active);
      return {
        allowed: false,
        bucket: rule.bucket,
        limit: rule.maxRequests,
        remaining: 0,
        resetSec: Math.ceil((oldest + rule.windowMs) / 1000),
        retryAfterSec,
      };
    }

    active.push(nowMs);
    this.hits.set(compositeKey, active);

    // Opportunistic bounded pruning to prevent unbounded isolate memory growth
    if (this.hits.size > this.maxTrackedKeys) {
      for (const [k, stamps] of this.hits) {
        if (stamps.length === 0 || stamps[stamps.length - 1]! <= cutoff) {
          this.hits.delete(k);
        }
        if (this.hits.size <= Math.floor(this.maxTrackedKeys * 0.75)) break;
      }
    }

    const oldest = active[0] ?? nowMs;
    return {
      allowed: true,
      bucket: rule.bucket,
      limit: rule.maxRequests,
      remaining: Math.max(0, rule.maxRequests - active.length),
      resetSec: Math.ceil((oldest + rule.windowMs) / 1000),
      retryAfterSec: 0,
    };
  }

  clear(): void {
    this.hits.clear();
  }
}

export const edgeRateLimiter = new SlidingWindowRateLimiter();

export function getClientIpFromRequest(c: Context): string {
  const cfIp = c.req.header("CF-Connecting-IP")?.trim();
  if (cfIp) return cfIp;
  const xff = c.req.header("X-Forwarded-For")?.split(",")[0]?.trim();
  if (xff) return xff;
  return "local-client";
}

export function enforceRateLimit(
  c: Context,
  rule: RateLimitRule,
  limiter: SlidingWindowRateLimiter = edgeRateLimiter
): Response | null {
  const ip = getClientIpFromRequest(c);
  const res = limiter.check(ip, rule);
  c.header("X-RateLimit-Limit", String(res.limit));
  c.header("X-RateLimit-Remaining", String(res.remaining));
  c.header("X-RateLimit-Reset", String(res.resetSec));

  if (!res.allowed) {
    c.header("Retry-After", String(res.retryAfterSec));
    return c.json(
      {
        error: `Rate limit exceeded for ${rule.bucket} (${rule.maxRequests} requests/min). Retry in ${res.retryAfterSec}s.`,
        code: "RATE_LIMIT_EXCEEDED",
        owasp_tags: ["LLM10"],
        retry_after_sec: res.retryAfterSec,
      },
      429
    );
  }
  return null;
}
