import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { getTemplate, saveTemplate } from "@/lib/mock/store";
import type { Template } from "@/lib/types";
import { isLive } from "@/server/live";
import { liveSaveTemplate, liveTemplate } from "@/server/live-config";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const t = (await isLive()) ? await liveTemplate(id) : getTemplate(id);
  return t ? ok(t) : fail("Template not found", 404);
}
export async function PUT(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as Template;
  if (await isLive()) return handle(() => liveSaveTemplate(id, body));
  return handle(() => saveTemplate(body));
}
