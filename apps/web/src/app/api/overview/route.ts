import { handle } from "@/lib/server/http";
import { getOverview } from "@/lib/mock/store";
import { isLive, liveOverview } from "@/server/live";

export async function GET(req: Request) {
  const range = new URL(req.url).searchParams.get("range") ?? "30d";
  if (await isLive()) return handle(() => liveOverview(range));
  return handle(() => getOverview(range));
}
