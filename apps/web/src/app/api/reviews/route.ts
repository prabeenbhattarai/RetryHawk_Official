import { handle } from "@/lib/server/http";
import { listReviews } from "@/lib/mock/store";
import { isLive, liveReviews } from "@/server/live";

export async function GET(req: Request) {
  const status = new URL(req.url).searchParams.get("status") ?? "pending";
  if (await isLive()) return handle(() => liveReviews(status));
  return handle(() => listReviews(status));
}
