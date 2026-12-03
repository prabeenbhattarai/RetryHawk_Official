import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { actOnPayment, getPayment, type PaymentAction } from "@/lib/mock/store";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const p = getPayment(id);
  return p ? ok(p) : fail("Payment not found", 404);
}

/** POST { action: "retry_now" | "run_next" | "send_reminder" | "pause" | "resume" | "mark_recovered" | "cancel" | "card_updated" | "note" } */
export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as PaymentAction;
  return handle(() => actOnPayment(id, body));
}
