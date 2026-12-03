import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { getTemplate, saveTemplate } from "@/lib/mock/store";
import type { Template } from "@/lib/types";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const t = getTemplate((await params).id);
  return t ? ok(t) : fail("Template not found", 404);
}
export async function PUT(req: Request) {
  const body = (await req.json()) as Template;
  return handle(() => saveTemplate(body));
}
