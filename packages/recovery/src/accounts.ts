import { createHash, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { CARD_UPDATE_SEQUENCE_STEPS, DEFAULT_POLICY, DEFAULT_SEQUENCE_STEPS, SCA_SEQUENCE_STEPS, checkBusinessEmail, domainsMatch } from "@retryhawk/core";
import { prisma, type Prisma } from "@retryhawk/db";
import { sendMessage } from "./messaging";
import { defaultSettings, ensureDefaultTemplates } from "./settings";

// Accounts: business-only sign-up, email verification, password and Google
// Workspace sign-in, and database sessions. No card data, no third-party
// auth library: passwords are hashed with scrypt, session tokens are random
// and only their sha256 is stored.

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;
const SESSION_DAYS = 30;
const CODE_MINUTES = 15;
const MAX_CODE_ATTEMPTS = 5;
const MAX_LOGIN_FAILURES = 5;
const LOCK_MINUTES = 15;
const json = (v: unknown) => v as Prisma.InputJsonValue;

export class AuthError extends Error {
  constructor(message: string, public reason: string) {
    super(message);
  }
}

/* --------------------------------- Secrets ---------------------------------- */

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, N, r, p, salt, key] = stored.split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p });
  return timingSafeEqual(expected, actual);
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function passwordProblem(pw: string): string | null {
  if (!pw || pw.length < 10) return "Use at least 10 characters.";
  if (!/[a-z]/i.test(pw) || !/\d/.test(pw)) return "Use letters and at least one number.";
  if (pw.length > 200) return "That password is too long.";
  return null;
}

/* ------------------------------- New merchants ------------------------------ */

/** Everything a new merchant needs to start: settings, review rules, templates and sequences. */
export async function provisionMerchant(o: { name: string; website?: string | null; country?: string }) {
  const db = prisma();
  const m = await db.merchant.create({
    data: { name: o.name, website: o.website ?? null, country: o.country ?? "US", reviewPolicy: json({ ...DEFAULT_POLICY }), settings: json({ ...defaultSettings(o.name), onboarded: false }) },
  });
  await ensureDefaultTemplates(m.id);
  await db.sequence.createMany({
    data: [
      { merchantId: m.id, name: "Smart recovery", description: "21-day plan: decline-aware retries plus friendly reminders.", isDefault: true, appliesTo: ["SOFT", "UNKNOWN"], endAction: "cancel", steps: json(DEFAULT_SEQUENCE_STEPS) },
      { merchantId: m.id, name: "Card update first", description: "Hard and fraud declines: no blind retries, push the card update link.", isDefault: false, appliesTo: ["HARD", "FRAUD"], endAction: "unpaid", steps: json(CARD_UPDATE_SEQUENCE_STEPS) },
      { merchantId: m.id, name: "SCA / 3DS authentication", description: "Send the hosted payment page so customers can confirm with their bank.", isDefault: false, appliesTo: ["AUTH_REQUIRED"], endAction: "unpaid", steps: json(SCA_SEQUENCE_STEPS) },
    ],
  });
  return m;
}

/* ---------------------------- Password sign-up ------------------------------ */

const isDev = () => process.env.NODE_ENV !== "production";

async function issueCode(userId: string, email: string) {
  const code = String(randomInt(100000, 1000000));
  await prisma().verificationCode.updateMany({ where: { userId, purpose: "signup", usedAt: null }, data: { usedAt: new Date() } });
  await prisma().verificationCode.create({ data: { userId, purpose: "signup", codeHash: sha256(code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) } });
  const res = await sendMessage({
    channel: "email",
    to: email,
    subject: `${code} is your RetryHawk code`,
    text: `Your RetryHawk verification code is ${code}.\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't sign up, you can ignore this email.`,
    html: `<p>Your RetryHawk verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It expires in ${CODE_MINUTES} minutes. If you didn't sign up, you can ignore this email.</p>`,
    fromName: "RetryHawk",
  });
  // Only in local development without a real email provider is the code returned to the page.
  return isDev() && res.transport === "dev-log" ? code : undefined;
}

export async function signupWithPassword(input: { name: string; company: string; website: string; email: string; password: string }) {
  const email = input.email?.trim().toLowerCase() ?? "";
  if (!input.name?.trim()) throw new AuthError("Tell us your name", "invalid");
  if (!input.company?.trim()) throw new AuthError("Enter your registered business name", "invalid");
  const chk = checkBusinessEmail(email);
  if (!chk.ok) throw new AuthError(chk.message, chk.reason);
  if (!input.website?.trim()) throw new AuthError("Enter your company website", "invalid");
  if (!domainsMatch(chk.domain, input.website)) throw new AuthError(`Your email domain (@${chk.domain}) must match your company website. Use the email on your business domain.`, "domain_mismatch");
  const problem = passwordProblem(input.password);
  if (problem) throw new AuthError(problem, "weak_password");

  const db = prisma();
  const existing = await db.user.findUnique({ where: { email } });
  if (existing?.verifiedAt) throw new AuthError("An account with this email already exists. Sign in instead.", "exists");
  const passwordHash = await hashPassword(input.password);
  let userId: string;
  if (existing) {
    // Either an unfinished sign-up (the owner starting again) or someone a teammate invited.
    // Only an owner's own unfinished sign-up may rename the company; an invite just sets
    // the person's name and password and keeps them in the team that invited them.
    await db.user.update({ where: { id: existing.id }, data: { name: input.name.trim(), passwordHash } });
    if (existing.role === "owner") {
      await db.merchant.update({ where: { id: existing.merchantId }, data: { name: input.company.trim(), website: input.website.trim() } });
    }
    userId = existing.id;
  } else {
    const m = await provisionMerchant({ name: input.company.trim(), website: input.website.trim() });
    const u = await db.user.create({ data: { merchantId: m.id, email, name: input.name.trim(), role: "owner", passwordHash } });
    userId = u.id;
  }
  const devCode = await issueCode(userId, email);
  return { email, devCode };
}

export async function resendCode(emailRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const u = await prisma().user.findUnique({ where: { email } });
  if (!u || u.verifiedAt) throw new AuthError("There's no pending sign-up for this email. Sign up again.", "invalid");
  return { sent: true, devCode: await issueCode(u.id, email) };
}

export async function verifyEmail(emailRaw: string, codeRaw: string) {
  const email = emailRaw.trim().toLowerCase();
  const db = prisma();
  const u = await db.user.findUnique({ where: { email } });
  if (!u) throw new AuthError("There's no pending sign-up for this email. Sign up again.", "invalid");
  if (u.verifiedAt) return u.id;
  const c = await db.verificationCode.findFirst({ where: { userId: u.id, purpose: "signup", usedAt: null }, orderBy: { createdAt: "desc" } });
  if (!c) throw new AuthError("Request a new code.", "code_invalid");
  if (c.expiresAt < new Date()) throw new AuthError("This code has expired. Request a new one.", "code_expired");
  if (c.attempts >= MAX_CODE_ATTEMPTS) throw new AuthError("Too many attempts. Request a new code.", "code_locked");
  if (sha256(codeRaw.trim()) !== c.codeHash) {
    await db.verificationCode.update({ where: { id: c.id }, data: { attempts: { increment: 1 } } });
    throw new AuthError("That code isn't right. Check your inbox and try again.", "code_invalid");
  }
  await db.$transaction([db.verificationCode.update({ where: { id: c.id }, data: { usedAt: new Date() } }), db.user.update({ where: { id: u.id }, data: { verifiedAt: new Date() } })]);
  await db.auditLog.create({ data: { merchantId: u.merchantId, actor: u.name, action: "account.verified", entity: "user", entityId: u.id, meta: email } });
  return u.id;
}

/* ------------------------------ Password login ------------------------------ */

export async function loginWithPassword(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const chk = checkBusinessEmail(email);
  if (!chk.ok) throw new AuthError(chk.message, chk.reason);
  const db = prisma();
  const u = await db.user.findUnique({ where: { email } });
  const bad = new AuthError("Incorrect email or password.", "bad_credentials");
  if (!u) {
    await verifyPassword(password, "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="); // same timing as a real check
    throw bad;
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) throw new AuthError(`Too many attempts. Try again in ${Math.ceil((u.lockedUntil.getTime() - Date.now()) / 60_000)} minutes.`, "locked");
  if (!u.passwordHash) throw new AuthError("This account signs in with Google.", "use_google");
  if (!(await verifyPassword(password, u.passwordHash))) {
    const failed = u.failedLogins + 1;
    await db.user.update({ where: { id: u.id }, data: { failedLogins: failed >= MAX_LOGIN_FAILURES ? 0 : failed, lockedUntil: failed >= MAX_LOGIN_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null } });
    throw bad;
  }
  if (!u.verifiedAt) throw new AuthError("Verify your work email before signing in.", "unverified");
  await db.user.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return u.id;
}

/* ------------------------------ Google sign-in ------------------------------ */

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  /** Google Workspace domain. Missing for personal Gmail accounts. */
  hd?: string;
}

/**
 * Sign in or register with a Google Workspace account. Personal Gmail is
 * refused: the hd claim proves the email belongs to a company domain that
 * Google has verified, so no email code is needed.
 */
export async function loginWithGoogle(p: GoogleProfile, company?: { name?: string; website?: string }) {
  if (!p.emailVerified) throw new AuthError("Google hasn't verified this email address.", "invalid");
  const email = p.email.toLowerCase();
  if (!p.hd) throw new AuthError("Use your company Google Workspace account. Personal Gmail accounts can't register.", "personal");
  const chk = checkBusinessEmail(email);
  if (!chk.ok) throw new AuthError(chk.message, chk.reason);
  if (!email.endsWith(`@${p.hd.toLowerCase()}`)) throw new AuthError("This Google account's email doesn't match its company domain.", "domain_mismatch");

  const db = prisma();
  const bySub = await db.user.findUnique({ where: { googleSub: p.sub } });
  if (bySub) {
    await db.user.update({ where: { id: bySub.id }, data: { lastLoginAt: new Date(), verifiedAt: bySub.verifiedAt ?? new Date() } });
    return { userId: bySub.id, created: false };
  }
  const byEmail = await db.user.findUnique({ where: { email } });
  if (byEmail) {
    // Same verified company email: link Google to the existing account.
    await db.user.update({ where: { id: byEmail.id }, data: { googleSub: p.sub, verifiedAt: byEmail.verifiedAt ?? new Date(), lastLoginAt: new Date() } });
    return { userId: byEmail.id, created: false };
  }
  // A colleague already registered this company domain: join it as a viewer, never as owner.
  const colleague = await db.user.findFirst({ where: { email: { endsWith: `@${p.hd.toLowerCase()}` }, verifiedAt: { not: null } }, orderBy: { createdAt: "asc" } });
  const merchantId = colleague
    ? colleague.merchantId
    : (await provisionMerchant({ name: company?.name?.trim() || prettyCompany(p.hd), website: company?.website?.trim() || p.hd })).id;
  const u = await db.user.create({ data: { merchantId, email, name: p.name ?? email.split("@")[0], role: colleague ? "viewer" : "owner", googleSub: p.sub, verifiedAt: new Date(), lastLoginAt: new Date() } });
  await db.auditLog.create({ data: { merchantId, actor: u.name, action: colleague ? "team.joined_with_google" : "account.registered_with_google", entity: "user", entityId: u.id, meta: email } });
  return { userId: u.id, created: true, joinedExisting: !!colleague };
}

const prettyCompany = (domain: string) => {
  const base = domain.split(".")[0];
  return base.charAt(0).toUpperCase() + base.slice(1);
};

/* --------------------------------- Sessions --------------------------------- */

export async function createSession(userId: string, userAgent?: string | null) {
  const token = randomBytes(32).toString("base64url");
  await prisma().session.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000), userAgent: userAgent?.slice(0, 200) ?? null } });
  return { token, maxAgeSeconds: SESSION_DAYS * 86_400 };
}

/** The signed-in user and their merchant, or null. Sliding expiry, refreshed at most hourly. */
export async function sessionUser(token: string | undefined | null) {
  if (!token) return null;
  const db = prisma();
  const s = await db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: { merchant: true } } } });
  if (!s || s.expiresAt < new Date() || !s.user.verifiedAt) return null;
  if (Date.now() - s.lastSeenAt.getTime() > 3_600_000) {
    await db.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000) } });
  }
  return { user: s.user, merchant: s.user.merchant };
}

export async function destroySession(token: string | undefined | null) {
  if (token) await prisma().session.deleteMany({ where: { tokenHash: sha256(token) } });
}
