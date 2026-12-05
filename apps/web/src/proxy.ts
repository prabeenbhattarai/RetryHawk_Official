import { NextResponse, type NextRequest } from "next/server";

// First line of defence, before any route runs:
//  - Dashboard pages need a session cookie (the layout then checks it against the database).
//  - API routes need a session cookie too, except the short public list below.
//  - Requests that change something must come from our own pages (Origin check), on top
//    of SameSite cookies, so another site can't trigger actions as a signed-in user.

const PUBLIC_API = [
  /^\/api\/auth\//, // sign up, verify, sign in, Google, session check, sign out
  /^\/api\/contact$/, // contact form for personal businesses
  /^\/api\/webhooks\/stripe$/, // Stripe, verified by signature
  /^\/api\/cron\/run-due$/, // Vercel Cron, verified by CRON_SECRET
  /^\/api\/update\//, // customer-facing card-update page
  /^\/api\/stripe\/connect\/callback$/, // returns from Stripe; checks the session itself
];

// Server-to-server callers that don't send a browser Origin.
const NO_ORIGIN_CHECK = [/^\/api\/webhooks\/stripe$/, /^\/api\/cron\/run-due$/];

const SESSION = "rh_session";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const signedIn = !!req.cookies.get(SESSION)?.value;

  if (pathname.startsWith("/api/")) {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !NO_ORIGIN_CHECK.some((r) => r.test(pathname))) {
      const origin = req.headers.get("origin");
      const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      if (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })()) {
        return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
      }
    }
    if (!signedIn && !PUBLIC_API.some((r) => r.test(pathname))) {
      return NextResponse.json({ error: "Sign in to continue.", reason: "signed_out" }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (signedIn) return NextResponse.next();
  const login = new URL("/login", req.url);
  login.searchParams.set("next", pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/dashboard/:path*", "/onboarding/:path*", "/api/:path*"] };
