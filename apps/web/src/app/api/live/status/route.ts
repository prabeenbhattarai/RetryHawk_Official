import { envFlag, isDryRun } from "@retryhawk/recovery";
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
  const connected = session && database ? (await prisma().connection.count({ where: { merchantId: session.merchant.id, provider: "stripe", status: "active" } })) > 0 : false;
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  return Response.json({
    connected,
    keyMode: key.startsWith("sk_live_") ? "live" : key ? "test" : null,
    // What this deployment sees, without revealing any secret values.
    config: {
      allowLive: envFlag("RETRYHAWK_ALLOW_LIVE"),
      allowLiveIsSet: process.env.RETRYHAWK_ALLOW_LIVE !== undefined,
      dryRunFlag: envFlag("RETRYHAWK_DRY_RUN"),
      connectClientId: process.env.STRIPE_CONNECT_CLIENT_ID ? "set" : "missing",
      connectWebhookSecret: process.env.STRIPE_CONNECT_WEBHOOK_SECRET ? "set" : "missing",
      appUrl: process.env.RETRYHAWK_APP_URL?.trim() ?? null,
      vercelEnv: process.env.VERCEL_ENV ?? null,
    },
    signedIn: !!session,
    live,
    database,
    dryRun: isDryRun(),
    stripeKey: !!process.env.STRIPE_SECRET_KEY,
    webhookSecret: !!process.env.STRIPE_WEBHOOK_SECRET,
    email: process.env.RESEND_API_KEY ? "resend" : "dev-log",
  });
}
