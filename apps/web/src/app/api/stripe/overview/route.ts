import { handle } from "@/lib/server/http";
import { saveMrrSettings, stripeOverview } from "@/server/stripe-overview";

// GET /api/stripe/overview[?refresh=1]: MRR, revenue and payment health of the connected Stripe account.
export const maxDuration = 60;

export async function GET(req: Request) {
  const refresh = new URL(req.url).searchParams.get("refresh") === "1";
  return handle(() => stripeOverview({ refresh }));
}

// PATCH /api/stripe/overview { recurringDiscounts, oneTimeDiscounts }: match Stripe's MRR settings.
export async function PATCH(req: Request) {
  return handle(async () => {
    const body = (await req.json().catch(() => ({}))) as { recurringDiscounts?: unknown; oneTimeDiscounts?: unknown };
    return saveMrrSettings({ recurringDiscounts: body.recurringDiscounts === true, oneTimeDiscounts: body.oneTimeDiscounts === true });
  });
}
