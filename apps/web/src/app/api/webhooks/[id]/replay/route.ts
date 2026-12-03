import { handle, type Ctx } from "@/lib/server/http";
import { replayWebhook } from "@/lib/mock/store";
import { isLive, liveReplay } from "@/server/live";

export async function POST(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  if (await isLive()) return handle(() => liveReplay(id));
  return handle(() => replayWebhook(id));
}
