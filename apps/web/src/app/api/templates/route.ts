import { handle } from "@/lib/server/http";
import { listTemplates, saveTemplate } from "@/lib/mock/store";
import type { Template } from "@/lib/types";

export async function GET() {
  return handle(() => listTemplates());
}
export async function POST(req: Request) {
  const body = (await req.json()) as Template;
  return handle(() => saveTemplate({ ...body, id: "tpl_" + Math.random().toString(36).slice(2, 8) }));
}
