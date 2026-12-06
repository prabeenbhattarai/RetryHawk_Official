import { handle } from "@/lib/server/http";
import { startTopUpCheckout } from "@/server/billing";

// POST: Stripe Checkout for a credit pack. Owner only.
export async function POST() {
  return handle(() => startTopUpCheckout());
}
