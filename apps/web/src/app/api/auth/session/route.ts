import { handle } from "@/lib/server/http";
import { getSession, getSettings } from "@/lib/mock/store";

export async function GET() {
  return handle(() => ({ user: getSession(), merchant: getSettings().merchant, testMode: getSettings().testMode }));
}
