import { runDue } from "@retryhawk/recovery";

// GET /api/cron/run-due
// Runs every recovery step that is due. Called by Vercel Cron (see
// vercel.json) or any scheduler. Protected by CRON_SECRET in production.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!secret && process.env.NODE_ENV === "production") {
    return Response.json({ error: "CRON_SECRET is not set" }, { status: 500 });
  }
  const summary = await runDue({ workerId: "cron" });
  return Response.json(summary);
}
