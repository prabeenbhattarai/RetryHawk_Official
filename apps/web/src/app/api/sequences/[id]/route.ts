import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { getSequence, saveSequence } from "@/lib/mock/store";
import type { Sequence } from "@/lib/types";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const s = getSequence((await params).id);
  return s ? ok(s) : fail("Sequence not found", 404);
}
export async function PUT(req: Request) {
  const body = (await req.json()) as Sequence;
  return handle(() => saveSequence(body));
}
