import { handle } from "@/lib/server/http";
import { simulateFailure, type SimulateInput } from "@/lib/mock/store";

/** Simulates Stripe sending invoice.payment_failed to our ingest endpoint. */
export async function POST(req: Request) {
  const body = (await req.json()) as SimulateInput;
  return handle(() => simulateFailure(body));
}
