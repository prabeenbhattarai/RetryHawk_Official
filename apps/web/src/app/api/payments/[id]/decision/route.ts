import { handle, type Ctx } from "@/lib/server/http";
import { previewDecision } from "@/lib/mock/store";

/** What the decision engine would do with this payment's next step. Read-only. */
export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  return handle(() => previewDecision(id));
}
