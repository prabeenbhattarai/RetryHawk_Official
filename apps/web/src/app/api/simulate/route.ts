import { handle } from "@/lib/server/http";
import { simulateFailure, type SimulateInput } from "@/lib/mock/store";
import { isLive, liveSimulate } from "@/server/live";

/** Simulates Stripe sending invoice.payment_failed. In live mode it goes through the real ingest pipeline. */
export async function POST(req: Request) {
  const body = (await req.json()) as SimulateInput;
  if (await isLive()) return handle(() => liveSimulate(body));
  return handle(() => simulateFailure(body));
}
