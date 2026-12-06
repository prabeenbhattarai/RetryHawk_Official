import { handle } from "@/lib/server/http";
import { readJson } from "@/server/request";
import { startPlanCheckout } from "@/server/billing";

// POST { plan }: Stripe Checkout for a plan (or an in-place plan change). Owner only.
export async function POST(req: Request) {
  return handle(async () => startPlanCheckout(String((await readJson<{ plan?: string }>(req, 200)).plan ?? "")));
}
