import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";

import { ensureDb, pool } from "@/lib/db";

export type RateLimitRule = {
  key: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: string;
};

export function clientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  const value =
    first ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "local";

  return value.slice(0, 64);
}

export function bucketKey(scope: string, value: string): string {
  const digest = createHash("sha256").update(value).digest("hex").slice(0, 32);
  return `${scope}:${digest}`;
}

export async function consumeRateLimit(
  rule: RateLimitRule
): Promise<RateLimitResult> {
  await ensureDb();

  const { rows } = await pool.query<{ count: number; reset_at: Date }>(
    `INSERT INTO rate_limits (bucket_key, count, reset_at)
     VALUES ($1, 1, now() + ($2::int * interval '1 second'))
     ON CONFLICT (bucket_key) DO UPDATE
     SET count = CASE
           WHEN rate_limits.reset_at <= now() THEN 1
           ELSE rate_limits.count + 1
         END,
         reset_at = CASE
           WHEN rate_limits.reset_at <= now()
             THEN now() + ($2::int * interval '1 second')
           ELSE rate_limits.reset_at
         END
     RETURNING count, reset_at`,
    [rule.key.slice(0, 120), rule.windowSeconds]
  );

  const row = rows[0];
  const resetAt = new Date(row.reset_at);
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((resetAt.getTime() - Date.now()) / 1000)
  );

  return {
    allowed: row.count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - row.count),
    retryAfterSeconds,
    resetAt: resetAt.toISOString(),
  };
}

export async function checkRateLimits(
  rules: RateLimitRule[]
): Promise<RateLimitResult | null> {
  if (process.env.RATE_LIMIT_DISABLED === "true") return null;

  for (const rule of rules) {
    const result = await consumeRateLimit(rule);
    if (!result.allowed) return result;
  }

  return null;
}

export function rateLimitResponse(result: RateLimitResult): Response {
  return Response.json(
    {
      error: "rate_limited",
      retryAfter: result.retryAfterSeconds,
      limit: result.limit,
      resetAt: result.resetAt,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    }
  );
}
