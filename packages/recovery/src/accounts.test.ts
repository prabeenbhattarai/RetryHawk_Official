import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@retryhawk/db";
import {
  AuthError,
  createSession,
  destroySession,
  hashPassword,
  loginWithGoogle,
  loginWithPassword,
  passwordProblem,
  resendCode,
  sessionUser,
  signupWithPassword,
  verifyEmail,
  verifyPassword,
} from "./accounts";

// Integration tests against the retryhawk_test database (see vitest.config).
const db = prisma();
const PASSWORD = "harbour-lights-42";

const signup = (over: Partial<Parameters<typeof signupWithPassword>[0]> = {}) =>
  signupWithPassword({ name: "Sam Lee", company: "Acme Analytics", website: "acme-analytics.io", email: "sam@acme-analytics.io", password: PASSWORD, ...over });

async function reason(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AuthError);
    return (e as AuthError).reason;
  }
  throw new Error("expected an AuthError");
}

beforeEach(async () => {
  await db.$executeRawUnsafe(`TRUNCATE "Merchant" CASCADE`);
});

describe("passwords", () => {
  it("hashes with a fresh salt and verifies", async () => {
    const a = await hashPassword(PASSWORD);
    const b = await hashPassword(PASSWORD);
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(await verifyPassword(PASSWORD, a)).toBe(true);
    expect(await verifyPassword("harbour-lights-43", a)).toBe(false);
    expect(await verifyPassword(PASSWORD, null)).toBe(false);
  });

  it("asks for 10+ characters with letters and a number", () => {
    expect(passwordProblem("short1")).toBeTruthy();
    expect(passwordProblem("onlyletterslong")).toBeTruthy();
    expect(passwordProblem("1234567890")).toBeTruthy();
    expect(passwordProblem(PASSWORD)).toBeNull();
  });
});

describe("email sign-up", () => {
  it("creates a merchant with defaults and requires the emailed code", async () => {
    const r = await signup();
    expect(r.devCode).toMatch(/^\d{6}$/);
    const u = await db.user.findUniqueOrThrow({ where: { email: "sam@acme-analytics.io" }, include: { merchant: { include: { sequences: true, templates: true } } } });
    expect(u.role).toBe("owner");
    expect(u.verifiedAt).toBeNull();
    expect(u.passwordHash).not.toContain(PASSWORD);
    expect(u.merchant.sequences).toHaveLength(3);
    expect(u.merchant.templates.length).toBeGreaterThan(0);

    expect(await reason(loginWithPassword("sam@acme-analytics.io", PASSWORD))).toBe("unverified");
    expect(await reason(verifyEmail("sam@acme-analytics.io", "000000"))).toBe("code_invalid");
    await verifyEmail("sam@acme-analytics.io", r.devCode!);
    expect(await loginWithPassword("SAM@acme-analytics.io ", PASSWORD)).toBe(u.id);
  });

  it("rejects personal email, mismatched domains and weak passwords", async () => {
    expect(await reason(signup({ email: "sam@gmail.com" }))).toBe("personal");
    expect(await reason(signup({ website: "other-company.com" }))).toBe("domain_mismatch");
    expect(await reason(signup({ password: "password" }))).toBe("weak_password");
    expect(await db.user.count()).toBe(0);
  });

  it("refuses a second account on a verified email", async () => {
    const r = await signup();
    await verifyEmail("sam@acme-analytics.io", r.devCode!);
    expect(await reason(signup())).toBe("exists");
  });

  it("a resent code replaces the old one, and codes lock after 5 wrong tries", async () => {
    const first = await signup();
    const { devCode } = await resendCode("sam@acme-analytics.io");
    expect(await reason(verifyEmail("sam@acme-analytics.io", first.devCode === devCode ? "999999" : first.devCode!))).toBe("code_invalid");
    for (let i = 0; i < 4; i++) await reason(verifyEmail("sam@acme-analytics.io", "000001"));
    expect(await reason(verifyEmail("sam@acme-analytics.io", devCode!))).toBe("code_locked");
  });
});

describe("invites", () => {
  it("an invited teammate who signs up joins that team and can't rename the company", async () => {
    const owner = await signup();
    await verifyEmail("sam@acme-analytics.io", owner.devCode!);
    const merchant = await db.merchant.findFirstOrThrow({ where: { users: { some: { email: "sam@acme-analytics.io" } } } });
    await db.user.create({ data: { merchantId: merchant.id, email: "ana@acme-analytics.io", name: "ana", role: "viewer" } });

    const r = await signup({ email: "ana@acme-analytics.io", name: "Ana Ruiz", company: "Hijacked Inc" });
    await verifyEmail("ana@acme-analytics.io", r.devCode!);
    const ana = await db.user.findUniqueOrThrow({ where: { email: "ana@acme-analytics.io" }, include: { merchant: true } });
    expect(ana.merchantId).toBe(merchant.id);
    expect(ana.role).toBe("viewer");
    expect(ana.merchant.name).toBe("Acme Analytics");
  });
});

describe("password sign-in", () => {
  it("locks the account for 15 minutes after 5 wrong passwords", async () => {
    const r = await signup();
    await verifyEmail("sam@acme-analytics.io", r.devCode!);
    for (let i = 0; i < 5; i++) expect(await reason(loginWithPassword("sam@acme-analytics.io", "wrong-password-1"))).toBe("bad_credentials");
    expect(await reason(loginWithPassword("sam@acme-analytics.io", PASSWORD))).toBe("locked");
  });

  it("gives the same answer for unknown emails and wrong passwords", async () => {
    expect(await reason(loginWithPassword("nobody@acme-analytics.io", PASSWORD))).toBe("bad_credentials");
  });
});

describe("Google Workspace", () => {
  const profile = { sub: "g-1", email: "maria@globex.io", emailVerified: true, name: "Maria Diaz", hd: "globex.io" };

  it("registers a new company and makes the first person the owner", async () => {
    const r = await loginWithGoogle(profile, { name: "Globex", website: "globex.io" });
    expect(r.created).toBe(true);
    const u = await db.user.findUniqueOrThrow({ where: { id: r.userId }, include: { merchant: true } });
    expect(u.role).toBe("owner");
    expect(u.verifiedAt).not.toBeNull();
    expect(u.merchant.name).toBe("Globex");
    expect((await loginWithGoogle(profile)).userId).toBe(r.userId);
  });

  it("colleagues on the same domain join as viewers, never owners", async () => {
    const owner = await loginWithGoogle(profile);
    const r = await loginWithGoogle({ ...profile, sub: "g-2", email: "li@globex.io", name: "Li" });
    expect(r.joinedExisting).toBe(true);
    const [a, b] = await Promise.all([db.user.findUniqueOrThrow({ where: { id: owner.userId } }), db.user.findUniqueOrThrow({ where: { id: r.userId } })]);
    expect(b.merchantId).toBe(a.merchantId);
    expect(b.role).toBe("viewer");
  });

  it("refuses personal Google accounts and unverified or mismatched emails", async () => {
    expect(await reason(loginWithGoogle({ ...profile, hd: undefined }))).toBe("personal");
    expect(await reason(loginWithGoogle({ ...profile, emailVerified: false }))).toBe("invalid");
    expect(await reason(loginWithGoogle({ ...profile, hd: "initech.io" }))).toBe("domain_mismatch");
    expect(await db.user.count()).toBe(0);
  });

  it("links Google to an existing email account", async () => {
    const r = await signup({ email: "maria@globex.io", website: "globex.io" });
    await verifyEmail("maria@globex.io", r.devCode!);
    const g = await loginWithGoogle(profile);
    expect(g.created).toBe(false);
    expect((await db.user.findUniqueOrThrow({ where: { id: g.userId } })).googleSub).toBe("g-1");
  });
});

describe("sessions", () => {
  it("stores only a hash of the token and can be revoked", async () => {
    const { userId } = await loginWithGoogle({ sub: "g-9", email: "kim@hooli.io", emailVerified: true, hd: "hooli.io" });
    const { token } = await createSession(userId, "vitest");
    expect(await db.session.count({ where: { tokenHash: token } })).toBe(0);
    expect((await sessionUser(token))?.user.id).toBe(userId);
    expect(await sessionUser("not-a-token")).toBeNull();
    await destroySession(token);
    expect(await sessionUser(token)).toBeNull();
  });

  it("ignores expired sessions", async () => {
    const { userId } = await loginWithGoogle({ sub: "g-8", email: "jo@hooli.io", emailVerified: true, hd: "hooli.io" });
    const { token } = await createSession(userId);
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await sessionUser(token)).toBeNull();
  });
});
