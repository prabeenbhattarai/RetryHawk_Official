import { handle } from "@/lib/server/http";
import { billingPortal } from "@/server/billing";

// POST: Stripe customer portal (cards, invoices, cancel). Owner only.
export async function POST() {
  return handle(() => billingPortal());
}
