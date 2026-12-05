import { prisma } from "@retryhawk/db";

// Fixed-window rate limiting in Postgres, so it works across every serverless
// instance without Redis. One atomic statement per check: concurrent requests
// can't both slip under the limit.

export class RateLimitError extends Error {
  status = 429;
  reason = "rate_limited";
  constructor(public retryAfterSeconds: number) {
    super(`Too many attempts. Please wait ${retryAfterSeconds >= 120 ? `${Math.ceil(retryAfterSeconds / 60)} minutes` : `${retryAfterSeconds} seconds`} and try again.`);
  }
}

/** Counts one hit on `key`. Throws RateLimitError once more than `limit` hits land in `windowSeconds`. */
export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const k = key.slice(0, 200);
  // Postgres computes the seconds left itself: no timestamp parsing in Node, so the
  // database's time zone can't skew it.
  const rows = await prisma().$queryRaw<{ count: number; retryAfter: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    VALUES (${k}, 1, now() + make_interval(secs => ${windowSeconds}))
    ON CONFLICT ("key") DO UPDATE SET
      "count"   = CASE WHEN "RateLimit"."resetAt" <= now() THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= now() THEN now() + make_interval(secs => ${windowSeconds}) ELSE "RateLimit"."resetAt" END
    RETURNING "count", CEIL(EXTRACT(EPOCH FROM ("resetAt" - now())))::int AS "retryAfter"`;
  const r = rows[0];
  if (r && r.count > limit) throw new RateLimitError(Math.max(1, Number(r.retryAfter)));
}

/** Drop expired counters (called from the cron). */
export async function pruneRateLimits() {
  return prisma().rateLimit.deleteMany({ where: { resetAt: { lt: new Date(Date.now() - 3600_000) } } });
}
