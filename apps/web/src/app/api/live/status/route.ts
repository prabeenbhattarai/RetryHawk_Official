import { isDryRun } from "@retryhawk/recovery";
import { prisma } from "@retryhawk/db";
import { isLive } from "@/server/live";
import { currentSession } from "@/server/session";

// Small status read for the dashboard's data switch.
export async function GET() {
  const live = await isLive();
  let database = false;
  if (live) {
    try {
      await prisma().$queryRaw`SELECT 1`;
      database = true;
    } catch {
      database = false;
    }
  }
  const session = await currentSession().catch(() => null);
  return Response.json({
    signedIn: !!session,
    live,
    database,
    dryRun: isDryRun(),
    stripeKey: !!process.env.STRIPE_SECRET_KEY,
    webhookSecret: !!process.env.STRIPE_WEBHOOK_SECRET,
    email: process.env.RESEND_API_KEY ? "resend" : "dev-log",
  });
}
