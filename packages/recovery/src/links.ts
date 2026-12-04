import { createHmac, timingSafeEqual } from "node:crypto";
import { appUrl } from "./env";

// Card-update links in reminders are signed, so nobody can guess another
// customer's link. The token only identifies the failed payment; the page
// it opens is hosted by the billing provider.

function secret() {
  const s = process.env.RETRYHAWK_LINK_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("RETRYHAWK_LINK_SECRET must be set in production");
  return "retryhawk-dev-link-secret";
}

const sign = (id: string) => createHmac("sha256", secret()).update(id).digest("base64url").slice(0, 22);

export function signPaymentLink(paymentId: string) {
  return `${paymentId}.${sign(paymentId)}`;
}

export function verifyPaymentLink(token: string): string | null {
  const [id, sig] = token.split(".");
  if (!id || !sig) return null;
  const expected = Buffer.from(sign(id));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

export function updateLinkFor(paymentId: string, messageId?: string) {
  return `${appUrl()}/u/${signPaymentLink(paymentId)}${messageId ? `?m=${messageId}` : ""}`;
}

// Expiring-card reminders aren't tied to a failed payment, so their links carry
// the merchant and Stripe customer instead (signed the same way).

export function cardLinkFor(merchantId: string, customerId: string) {
  const id = Buffer.from(`${merchantId}:${customerId}`).toString("base64url");
  return `${appUrl()}/u/card/${id}.${sign(`card:${id}`)}`;
}

export function verifyCardLink(token: string): { merchantId: string; customerId: string } | null {
  const [id, sig] = token.split(".");
  if (!id || !sig) return null;
  const expected = Buffer.from(sign(`card:${id}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [merchantId, customerId] = Buffer.from(id, "base64url").toString("utf8").split(":");
  return merchantId && customerId ? { merchantId, customerId } : null;
}
