import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { appUrl } from "@retryhawk/recovery";

// Google sign-in (OpenID Connect, authorization code flow with PKCE).
// Only Google Workspace accounts are accepted, which proves the company
// domain is verified by Google. Personal Gmail is refused.

export const GOOGLE_COOKIE = "rh_google";

const clientId = () => process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";

export function googleConfigured() {
  return !!(clientId() && clientSecret());
}

export const googleRedirectUri = () => `${appUrl()}/api/auth/google/callback`;

export function startGoogle() {
  const state = randomBytes(16).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
    hd: "*", // only offer Google Workspace accounts in the picker
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, state, nonce, verifier };
}

interface IdClaims {
  iss: string;
  aud: string;
  exp: number;
  nonce?: string;
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  hd?: string;
}

/**
 * Exchange the code for tokens. The ID token comes straight from Google's
 * token endpoint over TLS, so per OpenID Connect section 3.1.3.7 its claims
 * can be trusted without a separate signature check; we still verify
 * issuer, audience, expiry and nonce.
 */
export async function finishGoogle(code: string, verifier: string, nonce: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: googleRedirectUri(), grant_type: "authorization_code", code_verifier: verifier }),
  });
  const body = (await res.json()) as { id_token?: string; error_description?: string; error?: string };
  if (!res.ok || !body.id_token) throw new Error(body.error_description ?? body.error ?? "Google sign-in failed");
  const claims = JSON.parse(Buffer.from(body.id_token.split(".")[1], "base64url").toString("utf8")) as IdClaims;
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss)) throw new Error("Unexpected token issuer");
  if (claims.aud !== clientId()) throw new Error("Token was not issued for RetryHawk");
  if (claims.exp * 1000 < Date.now()) throw new Error("Google sign-in expired, please try again");
  if (claims.nonce !== nonce) throw new Error("Sign-in check failed, please try again");
  return { sub: claims.sub, email: claims.email, emailVerified: claims.email_verified === true, name: claims.name, hd: claims.hd };
}
