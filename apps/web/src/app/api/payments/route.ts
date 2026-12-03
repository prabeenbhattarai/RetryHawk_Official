import { handle } from "@/lib/server/http";
import { listPayments } from "@/lib/mock/store";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  return handle(() =>
    listPayments({ status: sp.get("status") ?? undefined, category: sp.get("category") ?? undefined, search: sp.get("q") ?? undefined, sort: sp.get("sort") ?? undefined }),
  );
}
