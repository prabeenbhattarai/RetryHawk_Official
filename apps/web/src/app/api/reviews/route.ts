import { handle } from "@/lib/server/http";
import { listReviews } from "@/lib/mock/store";

export async function GET(req: Request) {
  const status = new URL(req.url).searchParams.get("status") ?? "pending";
  return handle(() => listReviews(status));
}
