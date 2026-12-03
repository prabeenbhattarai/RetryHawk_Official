import { handle } from "@/lib/server/http";
import { getOverview } from "@/lib/mock/store";

export async function GET(req: Request) {
  const range = new URL(req.url).searchParams.get("range") ?? "30d";
  return handle(() => getOverview(range));
}
