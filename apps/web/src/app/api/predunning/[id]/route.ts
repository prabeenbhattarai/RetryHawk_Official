import { handle, type Ctx } from "@/lib/server/http";
import { markExpiringUpdated, remindExpiring } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveExpiringAct } from "@/server/live-more";

export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const { action } = (await req.json()) as { action: "remind" | "updated" };
  return handle(async () => {
    if (await isLive()) return liveExpiringAct(id, action);
    return action === "updated" ? markExpiringUpdated(id) : remindExpiring(id);
  });
}
