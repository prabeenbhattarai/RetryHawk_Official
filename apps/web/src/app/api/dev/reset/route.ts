import { handle } from "@/lib/server/http";
import { resetDb } from "@/lib/mock/store";

export async function POST() {
  return handle(() => {
    resetDb();
    return { ok: true };
  });
}
