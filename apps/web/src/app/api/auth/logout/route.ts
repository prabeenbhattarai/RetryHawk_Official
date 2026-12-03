import { handle } from "@/lib/server/http";
import { setSession } from "@/lib/mock/store";

export async function POST() {
  return handle(() => {
    setSession(null);
    return { ok: true };
  });
}
