import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { actOnPayment, getPayment, type PaymentAction } from "@/lib/mock/store";
import { isLive, liveAct, livePayment } from "@/server/live";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const p = (await isLive()) ? await livePayment(id) : getPayment(id);
  return p ? ok(p) : fail("Payment not found", 404);
}

/** POST { action: "retry_now" | "run_next" | "send_reminder" | "pause" | "resume" | "mark_recovered" | "cancel" | "card_updated" | "note" } */
export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as PaymentAction;
  if (await isLive()) return handle(() => liveAct(id, body as Parameters<typeof liveAct>[1]));
  return handle(() => actOnPayment(id, body));
}
