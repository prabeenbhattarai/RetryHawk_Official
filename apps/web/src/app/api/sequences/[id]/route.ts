import { fail, handle, ok, type Ctx } from "@/lib/server/http";
import { getSequence, saveSequence } from "@/lib/mock/store";
import type { Sequence } from "@/lib/types";
import { isLive } from "@/server/live";
import { liveSaveSequence, liveSequence } from "@/server/live-config";

export async function GET(_: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const s = (await isLive()) ? await liveSequence(id) : getSequence(id);
  return s ? ok(s) : fail("Sequence not found", 404);
}
export async function PUT(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const body = (await req.json()) as Sequence;
  if (await isLive()) return handle(() => liveSaveSequence(id, body));
  return handle(() => saveSequence(body));
}
