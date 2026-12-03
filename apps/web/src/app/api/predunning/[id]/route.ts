import { handle, type Ctx } from "@/lib/server/http";
import { markExpiringUpdated, remindExpiring } from "@/lib/mock/store";

export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const { action } = (await req.json()) as { action: "remind" | "updated" };
  return handle(() => (action === "updated" ? markExpiringUpdated(id) : remindExpiring(id)));
}
