import { timingSafeEqual } from "node:crypto";
import { pruneRateLimits, runDue } from "@retryhawk/recovery";
import { recordDailyMetrics } from "@/server/stripe-overview";

// GET /api/cron/run-due
// Runs every recovery step that is due. Called by Vercel Cron (see
// vercel.json) or any scheduler. Protected by CRON_SECRET in production.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (secret && (given.length !== expected.length || !timingSafeEqual(given, expected))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!secret && process.env.NODE_ENV === "production") {
    return Response.json({ error: "CRON_SECRET is not set" }, { status: 500 });
  }
  const summary = await runDue({ workerId: "cron" });
  // A few companies per run: each needs Stripe calls, and the cron runs every 5 minutes.
  const metrics = await recordDailyMetrics(3).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  await pruneRateLimits().catch(() => null);
  return Response.json({ ...summary, metrics });
}
