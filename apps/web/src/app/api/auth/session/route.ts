import { handle } from "@/lib/server/http";
import { getSettings } from "@/lib/mock/store";
import { currentSession } from "@/server/session";

/** Who is signed in. Without a session the demo workspace is shown. */
export async function GET() {
  return handle(async () => {
    const s = await currentSession().catch(() => null);
    if (s) {
      return {
        user: { name: s.user.name, email: s.user.email, role: s.user.role },
        merchant: { name: s.merchant.name, plan: s.merchant.plan },
        signedIn: true,
        googleEnabled: !!process.env.GOOGLE_CLIENT_ID,
      };
    }
    return { user: { name: "Alex Rivera", email: "founder@northwind.io", role: "owner" }, merchant: getSettings().merchant, signedIn: false, googleEnabled: !!process.env.GOOGLE_CLIENT_ID };
  });
}
