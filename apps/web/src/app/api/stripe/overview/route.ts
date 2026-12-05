import { handle } from "@/lib/server/http";
import { stripeOverview } from "@/server/stripe-overview";

// GET /api/stripe/overview[?refresh=1]: MRR, revenue and payment health of the connected Stripe account.
export const maxDuration = 60;

export async function GET(req: Request) {
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  return handle(() => stripeOverview({ refresh }));
}
