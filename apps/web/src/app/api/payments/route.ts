import { handle } from "@/lib/server/http";
import { listPayments } from "@/lib/mock/store";
import { isLive, livePayments } from "@/server/live";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = { status: sp.get("status") ?? undefined, category: sp.get("category") ?? undefined, search: sp.get("q") ?? undefined, sort: sp.get("sort") ?? undefined };
  if (await isLive()) return handle(() => livePayments(q));
  return handle(() => listPayments(q));
}
