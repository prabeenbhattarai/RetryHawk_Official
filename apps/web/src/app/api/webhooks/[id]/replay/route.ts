import { handle, type Ctx } from "@/lib/server/http";
import { replayWebhook } from "@/lib/mock/store";

export async function POST(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  return handle(() => replayWebhook(id));
}
