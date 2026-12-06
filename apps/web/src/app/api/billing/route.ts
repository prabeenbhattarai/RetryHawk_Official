import { handle } from "@/lib/server/http";
import { billingStatus } from "@/server/billing";

// GET /api/billing: plan, status, credits and waiver for the signed-in company.
export async function GET() {
  return handle(() => billingStatus());
}
