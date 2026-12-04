import { handle } from "@/lib/server/http";
import { disconnectStripe } from "@retryhawk/recovery";
import { HttpError, requireMerchant } from "@/server/session";

export async function POST() {
  return handle(async () => {
    const s = await requireMerchant();
    if (s.user.role !== "owner") throw new HttpError("Only the owner can disconnect Stripe.", 403);
    await disconnectStripe(s.merchant.id);
    return { ok: true };
  });
}
