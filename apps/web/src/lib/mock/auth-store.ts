import "server-only";
import { checkBusinessEmail, domainsMatch } from "../core/email-policy";
import { audit, getSettings, setSession, updateSettings } from "./store";

// Mock account registry: business sign-ups must verify their work email
// with a 6-digit code before they can sign in.
interface Pending { name: string; company: string; website: string; code: string; expires: number; attempts: number }
interface AuthDB {
  verified: Map<string, { name: string; company: string }>;
  pending: Map<string, Pending>;
  contacts: { id: string; at: string; name: string; email: string; business: string; website?: string; revenue: string; provider: string; message: string }[];
}
const g = globalThis as unknown as { __retryhawkAuth?: AuthDB };
function adb(): AuthDB {
  if (!g.__retryhawkAuth)
    g.__retryhawkAuth = { verified: new Map([["founder@northwind.io", { name: "Alex Rivera", company: "Northwind Labs" }]]), pending: new Map(), contacts: [] };
  return g.__retryhawkAuth;
}

const code6 = () => String(Math.floor(100000 + Math.random() * 900000));

export class AuthError extends Error {
  constructor(message: string, public reason?: string) {
    super(message);
  }
}

export function signup(input: { name: string; company: string; website: string; email: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  if (!input.name?.trim()) throw new AuthError("Tell us your name");
  if (!input.company?.trim()) throw new AuthError("Enter your registered business name");
  const chk = checkBusinessEmail(email);
  if (!chk.ok) throw new AuthError(chk.message, chk.reason);
  if (!input.website?.trim()) throw new AuthError("Enter your company website");
  if (!domainsMatch(chk.domain, input.website))
    throw new AuthError(`Your email domain (@${chk.domain}) must match your company website. Use the email on your business domain.`, "domain_mismatch");
  if (!input.password || input.password.length < 8) throw new AuthError("Password must be at least 8 characters");
  if (adb().verified.has(email)) throw new AuthError("An account with this email already exists. Sign in instead.", "exists");
  const code = code6();
  adb().pending.set(email, { name: input.name.trim(), company: input.company.trim(), website: input.website.trim(), code, expires: Date.now() + 15 * 60_000, attempts: 0 });
  return { verify: true, email, devCode: code };
}

export function resend(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const p = adb().pending.get(email);
  if (!p) throw new AuthError("No pending verification for this email. Please sign up again.");
  p.code = code6();
  p.expires = Date.now() + 15 * 60_000;
  p.attempts = 0;
  return { sent: true, devCode: p.code };
}

export function verify(emailRaw: string, code: string) {
  const email = emailRaw.trim().toLowerCase();
  const p = adb().pending.get(email);
  if (!p) throw new AuthError("No pending verification for this email. Please sign up again.");
  if (Date.now() > p.expires) throw new AuthError("This code has expired. Request a new one.");
  if (++p.attempts > 5) throw new AuthError("Too many attempts. Request a new code.");
  if (code.trim() !== p.code) throw new AuthError("That code isn't right. Check your inbox and try again.");
  adb().pending.delete(email);
  adb().verified.set(email, { name: p.name, company: p.company });
  setSession({ email, name: p.name });
  updateSettings({ merchant: { ...getSettings().merchant, name: p.company }, onboarded: false });
  audit(p.name, "account.verified", "user", email, `Business: ${p.company} (${p.website})`);
  return { ok: true };
}

export function login(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const chk = checkBusinessEmail(email);
  if (!chk.ok) throw new AuthError(chk.message, chk.reason);
  if (adb().pending.has(email)) throw new AuthError("Verify your work email before signing in.", "unverified");
  if (!password || password.length < 8) throw new AuthError("Incorrect email or password");
  const acct = adb().verified.get(email);
  // Local demo: unknown business emails are accepted so every flow is explorable.
  const name = acct?.name ?? email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  setSession({ email, name });
  return { ok: true, requires2fa: email.startsWith("2fa") };
}

export function contact(input: AuthDB["contacts"][number]) {
  if (!input.name?.trim()) throw new AuthError("Tell us your name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email ?? "")) throw new AuthError("Enter a valid email address");
  if (!input.business?.trim()) throw new AuthError("Tell us what your business does");
  const row = { ...input, id: "ct_" + Date.now().toString(36), at: new Date().toISOString() };
  adb().contacts.unshift(row);
  return { ok: true, reference: row.id.toUpperCase() };
}
