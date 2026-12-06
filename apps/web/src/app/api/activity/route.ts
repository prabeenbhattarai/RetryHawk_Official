import { handle } from "@/lib/server/http";
import { liveActivity } from "@/server/activity";

// GET /api/activity: what the recovery engine is doing for this company right now.
export const dynamic = "force-dynamic";

export async function GET() {
  return handle(() => liveActivity());
}
