import { handle } from "@/lib/server/http";
import { balanceSummary } from "@/server/balance";

// GET /api/balance?from=&to=: recovered, fees, credits and invoices for a period.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return handle(() => balanceSummary(q.get("from"), q.get("to")));
}
