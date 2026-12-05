import { prisma } from "@retryhawk/db";
import { handle } from "@/lib/server/http";
import { requireMerchant } from "@/server/session";

// GET /api/live/changes: one cheap read the dashboard polls to notice new Stripe
// activity (set by webhooks) without reloading anything.
export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const { merchant } = await requireMerchant();
    const m = await prisma().merchant.findUnique({ where: { id: merchant.id }, select: { stripeChangedAt: true } });
    return { changedAt: m?.stripeChangedAt?.toISOString() ?? null };
  });
}
