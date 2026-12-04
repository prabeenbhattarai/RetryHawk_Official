import { NextResponse, type NextRequest } from "next/server";

// Fast first check: no session cookie means no dashboard. The dashboard layout
// then validates the session against the database (expired or revoked tokens).
export function proxy(req: NextRequest) {
  if (req.cookies.get("rh_session")?.value) return NextResponse.next();
  const login = new URL("/login", req.url);
  login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/dashboard/:path*", "/onboarding/:path*"] };
