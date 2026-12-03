import { handle, type Ctx } from "@/lib/server/http";
import { actOnReview } from "@/lib/mock/store";

/** POST { action: "approve" | "reject", alternative?: number, note?: string } */
export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as { action: "approve" | "reject"; alternative?: number; note?: string };
  return handle(() => actOnReview(id, body));
}
