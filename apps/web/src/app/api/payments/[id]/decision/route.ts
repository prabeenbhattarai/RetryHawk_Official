import { handle, type Ctx } from "@/lib/server/http";
import { previewDecision } from "@/lib/mock/store";
import { isLive, livePreview } from "@/server/live";

/** What the decision engine would do with this payment's next step. Read-only. */
export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  if (await isLive()) return handle(() => livePreview(id));
  return handle(() => previewDecision(id));
}
