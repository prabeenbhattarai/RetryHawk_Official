import { handle } from "@/lib/server/http";
import { currentSession } from "@/server/session";

/** Who is signed in (public: the site and auth pages ask). */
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
    return { user: null, merchant: null, signedIn: false, googleEnabled: !!process.env.GOOGLE_CLIENT_ID };
  });
}
