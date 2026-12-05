import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@retryhawk/db";
import { RateLimitError, pruneRateLimits, rateLimit } from "./rate-limit";

// Integration tests against the retryhawk_test database (see vitest.config).
const db = prisma();

beforeEach(async () => {
  await db.rateLimit.deleteMany();
});

describe("rate limits", () => {
  it("allows up to the limit, then refuses with a wait time", async () => {
    for (let i = 0; i < 3; i++) await rateLimit("t:a", 3, 60);
    const e = await rateLimit("t:a", 3, 60).catch((x) => x);
    expect(e).toBeInstanceOf(RateLimitError);
    expect(e.status).toBe(429);
    expect(e.retryAfterSeconds).toBeGreaterThan(0);
    expect(e.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it("keeps keys separate", async () => {
    await rateLimit("t:b", 1, 60);
    await expect(rateLimit("t:c", 1, 60)).resolves.toBeUndefined();
  });

  it("counts concurrent requests exactly once each", async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => rateLimit("t:burst", 5, 60)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
  });

  it("starts a fresh window once the old one has passed", async () => {
    await rateLimit("t:d", 1, 60);
    await db.rateLimit.update({ where: { key: "t:d" }, data: { resetAt: new Date(Date.now() - 1000) } });
    await expect(rateLimit("t:d", 1, 60)).resolves.toBeUndefined();
  });

  it("prunes long-expired counters", async () => {
    await rateLimit("t:old", 1, 60);
    await db.rateLimit.update({ where: { key: "t:old" }, data: { resetAt: new Date(Date.now() - 2 * 3600_000) } });
    await pruneRateLimits();
    expect(await db.rateLimit.count({ where: { key: "t:old" } })).toBe(0);
  });
});
