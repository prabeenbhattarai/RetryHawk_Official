import "server-only";
import { cookies } from "next/headers";
import { sessionUser } from "@retryhawk/recovery";

// Session cookie helpers for route handlers. The cookie holds a random token;
// the database keeps only its hash (see @retryhawk/recovery accounts).

export const SESSION_COOKIE = "rh_session";

export class HttpError extends Error {
  constructor(message: string, public status: number, public reason?: string) {
    super(message);
  }
}

export async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return sessionUser(token);
}

/** The signed-in user's merchant, or a 401 the dashboard turns into a sign-in prompt. */
export async function requireMerchant() {
  const s = await currentSession();
  if (!s) throw new HttpError("Sign in to see your live data.", 401, "signed_out");
  return s;
}

/** Owners and admins change things; viewers can only look. */
export async function requireWriter() {
  const s = await requireMerchant();
  if (s.user.role !== "owner" && s.user.role !== "admin") throw new HttpError("You have view-only access. Ask an owner or admin to make this change.", 403, "forbidden");
  return s;
}

/** Only the owner manages the team and the billing connection. */
export async function requireOwner() {
  const s = await requireMerchant();
  if (s.user.role !== "owner") throw new HttpError("Only the account owner can do this.", 403, "forbidden");
  return s;
}

export async function setSessionCookies(token: string, maxAgeSeconds: number) {
  const jar = await cookies();
  const secure = process.env.NODE_ENV === "production";
  jar.set(SESSION_COOKIE, token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: maxAgeSeconds });
}

export async function clearSessionCookies() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
