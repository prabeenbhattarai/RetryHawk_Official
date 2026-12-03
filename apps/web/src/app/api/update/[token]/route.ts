import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { actOnPayment, lookupUpdateToken } from "@/lib/mock/store";

// Customer-facing card-update link. In production this creates a Stripe
// Billing Portal session and redirects. Card data never touches RetryHawk.
export async function GET(_: Request, { params }: Ctx<"token">) {
  const t = lookupUpdateToken((await params).token);
  return t ? ok(t) : fail("This link has expired", 404);
}
export async function POST(_: Request, { params }: Ctx<"token">) {
  const { token } = await params;
  return handle(() => actOnPayment(token, { action: "card_updated" }, "Customer"));
}
