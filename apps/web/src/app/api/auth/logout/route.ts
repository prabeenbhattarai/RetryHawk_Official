import { cookies } from "next/headers";
import { handle } from "@/lib/server/http";
import { destroySession } from "@retryhawk/recovery";
import { SESSION_COOKIE, clearSessionCookies } from "@/server/session";

export async function POST() {
  return handle(async () => {
    await destroySession((await cookies()).get(SESSION_COOKIE)?.value);
    await clearSessionCookies();
    return { ok: true };
  });
}
