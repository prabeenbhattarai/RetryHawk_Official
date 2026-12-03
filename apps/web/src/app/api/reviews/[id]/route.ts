import { handle, type Ctx } from "@/lib/server/http";
import { actOnReview } from "@/lib/mock/store";
import { isLive, liveReviewAct } from "@/server/live";

/** POST { action: "approve" | "reject", alternative?: number, note?: string } */
export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as { action: "approve" | "reject"; alternative?: number; note?: string };
  if (await isLive()) return handle(() => liveReviewAct(id, body));
  return handle(() => actOnReview(id, body));
}
