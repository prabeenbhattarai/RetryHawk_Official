import { toMajor } from "@retryhawk/core";

// Outgoing reminders. Email goes through Resend when RESEND_API_KEY is set;
// otherwise every message is written to the log (dev transport), so the
// whole flow can be tested without sending anything. SMS and WhatsApp use the
// dev transport until Twilio is connected.

import { isDryRun } from "./env";

export type MessageKind = "message" | "card_update_link" | "auth_link" | "final";
export type Channel = "email" | "sms" | "whatsapp";

export interface RenderInput {
  kind: MessageKind;
  merchantName: string;
  customerName?: string | null;
  amountMinor: number;
  currency: string;
  planName?: string | null;
  cardLast4?: string | null;
  link: string;
}

export interface Rendered {
  subject: string;
  text: string;
  html: string;
}

const firstName = (n?: string | null) => (n ? n.trim().split(/\s+/)[0] : "there");

function money(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(toMajor(amountMinor, currency));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain, friendly copy. Merchants will be able to edit these as templates. */
export function renderMessage(i: RenderInput): Rendered {
  const amount = money(i.amountMinor, i.currency);
  const plan = i.planName ?? "subscription";
  const hi = `Hi ${firstName(i.customerName)},`;
  let subject: string;
  let lines: string[];
  let cta: string;
  switch (i.kind) {
    case "card_update_link":
      subject = `Action needed: update your card for ${i.merchantName}`;
      lines = [hi, `The card${i.cardLast4 ? ` ending in ${i.cardLast4}` : ""} on file can't be charged for your ${plan} (${amount}).`, "Adding a new card takes about 30 seconds. The page is hosted securely by our payment provider, so we never see your card details."];
      cta = "Add a new card";
      break;
    case "auth_link":
      subject = "Your bank needs you to confirm a payment";
      lines = [hi, `Your bank asked for an extra security check before we can take ${amount} for your ${plan}.`, "It only takes a moment and is handled by your bank."];
      cta = "Confirm payment";
      break;
    case "final":
      subject = `Last reminder: your ${i.merchantName} payment`;
      lines = [hi, `We still haven't been able to collect ${amount} for your ${plan}.`, "If it isn't sorted soon, your access may be paused. If you meant to cancel, you don't need to do anything."];
      cta = "Update payment method";
      break;
    default:
      subject = `Quick heads-up about your ${plan} payment`;
      lines = [hi, `We tried to take ${amount} for your ${plan}, but your bank declined it. These things happen, and it's often just a temporary hiccup.`, "We'll try again automatically. If you'd like to fix it now, it takes about 30 seconds."];
      cta = "Update payment method";
  }
  const sign = `Thanks,\n${i.merchantName}`;
  const text = `${lines.join("\n\n")}\n\n${cta}: ${i.link}\n\n${sign}`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.6;color:#13150f;max-width:520px">
${lines.map((l) => `<p>${esc(l)}</p>`).join("\n")}
<p style="margin:28px 0"><a href="${esc(i.link)}" style="background:#1d5b3a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">${esc(cta)}</a></p>
<p>${esc(sign).replace("\n", "<br>")}</p>
</div>`;
  return { subject, text, html };
}

/** Short text for SMS and WhatsApp. */
export function renderShort(i: RenderInput) {
  const amount = money(i.amountMinor, i.currency);
  return i.kind === "auth_link"
    ? `${i.merchantName}: your bank needs you to confirm a payment of ${amount}. ${i.link}`
    : `${i.merchantName}: your payment of ${amount} didn't go through. Update your card: ${i.link} Reply STOP to opt out.`;
}

export interface SendResult {
  ok: boolean;
  transport: "resend" | "dev-log" | "dry-run";
  providerMessageId?: string;
  error?: string;
}

/**
 * `toCustomer` marks messages to a merchant's customers (reminders, card-expiry notices).
 * In dry run those are only logged, never delivered, so a merchant can watch RetryHawk
 * work on real data without anyone being contacted. Account emails (sign-up codes) and
 * test sends to the merchant themselves always go out.
 */
export async function sendMessage(m: { channel: Channel; to: string; subject?: string; text: string; html?: string; fromName: string; toCustomer?: boolean; dryRun?: boolean }): Promise<SendResult> {
  if (m.toCustomer && (isDryRun() || m.dryRun)) {
    console.log(`[retryhawk:dry-run:${m.channel}] not sent to=${m.to}${m.subject ? ` subject="${m.subject}"` : ""}`);
    return { ok: true, transport: "dry-run", providerMessageId: `dry_${Date.now().toString(36)}` };
  }
  if (m.channel === "email" && process.env.RESEND_API_KEY) {
    const from = process.env.EMAIL_FROM ?? `${m.fromName} <onboarding@resend.dev>`;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    return res.ok ? { ok: true, transport: "resend", providerMessageId: body.id } : { ok: false, transport: "resend", error: body.message ?? `Resend returned ${res.status}` };
  }
  console.log(`[retryhawk:${m.channel}] to=${m.to}${m.subject ? ` subject="${m.subject}"` : ""}\n${m.text}\n`);
  return { ok: true, transport: "dev-log", providerMessageId: `dev_${Date.now().toString(36)}` };
}
