import { handle } from "@/lib/server/http";
import { listTemplates, saveTemplate } from "@/lib/mock/store";
import type { Template } from "@/lib/types";
import { isLive } from "@/server/live";
import { liveCreateTemplate, liveTemplates } from "@/server/live-config";

export async function GET() {
  if (await isLive()) return handle(() => liveTemplates());
  return handle(() => listTemplates());
}
export async function POST(req: Request) {
  const body = (await req.json()) as Template;
  if (await isLive()) return handle(() => liveCreateTemplate(body));
  return handle(() => saveTemplate({ ...body, id: "tpl_" + Math.random().toString(36).slice(2, 8) }));
}
