import { prisma } from "@retryhawk/db";
import { appUrl, stripe } from "./env";

// Stripe Connect (OAuth, Standard accounts): each merchant connects their own
// Stripe account. RetryHawk then acts on it with the platform key plus the
// Stripe-Account header, so no merchant API keys are ever pasted or stored.

export class ConnectError extends Error {}

export function connectConfigured() {
  return !!(process.env.STRIPE_CONNECT_CLIENT_ID && process.env.STRIPE_SECRET_KEY);
}

export function connectRedirectUri() {
  return `${appUrl()}/api/stripe/connect/callback`;
}

/** Where to send the merchant to approve access. `state` must be checked on return. */
export function connectAuthorizeUrl(state: string, prefill?: { email?: string; url?: string; businessName?: string }) {
  const clientId = process.env.STRIPE_CONNECT_CLIENT_ID;
  if (!clientId) throw new ConnectError("Stripe Connect isn't configured (STRIPE_CONNECT_CLIENT_ID).");
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, scope: "read_write", state, redirect_uri: connectRedirectUri() });
  if (prefill?.email) q.set("stripe_user[email]", prefill.email);
  if (prefill?.url) q.set("stripe_user[url]", prefill.url);
  if (prefill?.businessName) q.set("stripe_user[business_name]", prefill.businessName);
  return `https://connect.stripe.com/oauth/authorize?${q}`;
}

/** Finish OAuth: swap the code for the connected account id and store the connection. */
export async function completeConnect(merchantId: string, code: string) {
  let s: ReturnType<typeof stripe>;
  try {
    s = stripe();
  } catch (e) {
    // e.g. a live key without RETRYHAWK_ALLOW_LIVE=true
    throw new ConnectError(e instanceof Error ? e.message : "The Stripe key on this server can't be used.");
  }
  if (!s) throw new ConnectError("STRIPE_SECRET_KEY is not set.");
  let token: Awaited<ReturnType<typeof s.oauth.token>>;
  try {
    token = await s.oauth.token({ grant_type: "authorization_code", code });
  } catch (e) {
    // Stripe's OAuth errors are safe to show and say exactly what's wrong.
    const msg = e instanceof Error ? e.message : String(e);
    const hint = /does not belong|not belong to you|no such authorization code|invalid_grant/i.test(msg)
      ? " This usually means STRIPE_SECRET_KEY and STRIPE_CONNECT_CLIENT_ID come from different Stripe accounts, or one is test and the other live."
      : /expired|already been used/i.test(msg)
        ? " Click Connect Stripe again."
        : "";
    throw new ConnectError(`Stripe refused the connection: ${msg}.${hint}`.replace(/\.\./g, "."));
  }
  const accountId = token.stripe_user_id;
  if (!accountId) throw new ConnectError("Stripe didn't return an account id.");
  const db = prisma();
  const taken = await db.connection.findUnique({ where: { provider_externalAccountId: { provider: "stripe", externalAccountId: accountId } } });
  if (taken && taken.merchantId !== merchantId && taken.status === "active") {
    throw new ConnectError("This Stripe account is already connected to another RetryHawk workspace.");
  }
  const displayName = await fetchAccountName(accountId);
  const connection = await db.connection.upsert({
    where: { provider_externalAccountId: { provider: "stripe", externalAccountId: accountId } },
    update: { merchantId, status: "active", livemode: !!token.livemode, scopes: token.scope ?? null, connectedAt: new Date(), ...(displayName ? { displayName } : {}) },
    create: { merchantId, provider: "stripe", externalAccountId: accountId, status: "active", livemode: !!token.livemode, scopes: token.scope ?? null, displayName },
  });
  // One billing account at a time: any other Stripe account this company had connected
  // is replaced (and RetryHawk's access to it revoked), so their data never mixes.
  const others = await db.connection.findMany({ where: { merchantId, provider: "stripe", status: "active", NOT: { id: connection.id } } });
  for (const o of others) {
    if (o.externalAccountId !== "self" && process.env.STRIPE_CONNECT_CLIENT_ID) {
      await s.oauth.deauthorize({ client_id: process.env.STRIPE_CONNECT_CLIENT_ID, stripe_user_id: o.externalAccountId }).catch(() => null);
    }
    await db.connection.update({ where: { id: o.id }, data: { status: "replaced" } });
    await db.auditLog.create({ data: { merchantId, actor: "Owner", action: "integration.replaced", entity: "connection", entityId: o.id, meta: `Stripe ${o.externalAccountId} replaced by ${accountId}` } });
  }
  await db.auditLog.create({ data: { merchantId, actor: "Owner", action: "integration.connected", entity: "connection", entityId: connection.id, meta: `Stripe ${accountId} (${token.livemode ? "live" : "test"} mode)` } });
  return connection;
}

/** Revoke RetryHawk's access in Stripe and stop using the connection. */
export async function disconnectStripe(merchantId: string) {
  const db = prisma();
  const conn = await db.connection.findFirst({ where: { merchantId, provider: "stripe", status: "active", NOT: { externalAccountId: "self" } } });
  if (!conn) throw new ConnectError("No Stripe account is connected.");
  const s = stripe();
  if (s && process.env.STRIPE_CONNECT_CLIENT_ID) {
    try {
      await s.oauth.deauthorize({ client_id: process.env.STRIPE_CONNECT_CLIENT_ID, stripe_user_id: conn.externalAccountId });
    } catch (e) {
      // Already revoked on Stripe's side; still mark it disconnected here.
      console.warn("[stripe connect] deauthorize", e instanceof Error ? e.message : e);
    }
  }
  await db.connection.update({ where: { id: conn.id }, data: { status: "revoked" } });
  await db.auditLog.create({ data: { merchantId, actor: "Owner", action: "integration.disconnected", entity: "connection", entityId: conn.id, meta: conn.externalAccountId } });
}

/** Called when the merchant removes RetryHawk from their Stripe dashboard. */
export async function markConnectionRevoked(accountId: string) {
  await prisma().connection.updateMany({ where: { provider: "stripe", externalAccountId: accountId }, data: { status: "revoked" } });
}

/** The account's name as Stripe shows it: dashboard display name, business name, or email. */
export async function fetchAccountName(accountId: string): Promise<string | null> {
  const s = stripe();
  if (!s) return null;
  try {
    const a = accountId === "self" ? await s.accounts.retrieveCurrent() : await s.accounts.retrieve(accountId);
    return a.settings?.dashboard?.display_name || a.business_profile?.name || a.email || null;
  } catch {
    return null;
  }
}
