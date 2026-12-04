import { toMajor } from "./geo";
import type { TemplateDef } from "./templates-default";

export * from "./templates-default";

// Renders merchant templates into the email, SMS or WhatsApp that is sent.
// Plain text and HTML come from the same body: paragraphs separated by a
// blank line, and a paragraph that is only [text](url) becomes a button.

export interface TemplateVars {
  customerName?: string | null;
  amountMinor: number;
  currency: string;
  planName?: string | null;
  cardLast4?: string | null;
  cardExp?: string | null;
  merchantName: string;
  updateLink: string;
  pauseDate?: string | null;
}

export const TEMPLATE_VARIABLES = ["customer.first_name", "customer.name", "amount", "plan_name", "update_link", "short_link", "card.last4", "card.exp", "merchant.name", "pause_date"] as const;

export function formatMoney(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(toMajor(amountMinor, currency));
}

function values(v: TemplateVars): Record<string, string> {
  const first = v.customerName?.trim().split(/\s+/)[0];
  return {
    "customer.first_name": first || "there",
    "customer.name": v.customerName?.trim() || "there",
    amount: formatMoney(v.amountMinor, v.currency),
    plan_name: v.planName || "subscription",
    update_link: v.updateLink,
    short_link: v.updateLink,
    "card.last4": v.cardLast4 || "on file",
    "card.exp": v.cardExp || "soon",
    "merchant.name": v.merchantName,
    pause_date: v.pauseDate || "soon",
  };
}

/** Replace {{variables}}. Unknown variables are left as they are so mistakes are visible in previews. */
export function fill(text: string, v: TemplateVars, escapeHtml = false): string {
  const map = values(v);
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, key: string) => {
    const val = map[key];
    if (val === undefined) return whole;
    return escapeHtml ? esc(val) : val;
  });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const BUTTON = /^\[([^\]]+)\]\((.+)\)$/;

export interface RenderedMessage {
  subject?: string;
  text: string;
  html?: string;
}

export function renderTemplate(t: Pick<TemplateDef, "channel" | "subject" | "preheader" | "body">, v: TemplateVars, brand: { primary?: string } = {}): RenderedMessage {
  const paragraphs = t.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const text = paragraphs.map((p) => {
    const m = fill(p, v).match(BUTTON);
    if (m) return /^https?:\/\//.test(m[2]) ? `${m[1]}: ${m[2]}` : m[1];
    return fill(p, v);
  }).join("\n\n");
  if (t.channel !== "email") return { text };

  const color = /^#[0-9a-f]{3,8}$/i.test(brand.primary ?? "") ? brand.primary! : "#1d5b3a";
  const body = paragraphs
    .map((p) => {
      const raw = fill(p, v).match(BUTTON);
      if (raw && /^https?:\/\//.test(raw[2])) {
        return `<p style="margin:28px 0"><a href="${esc(raw[2])}" style="background:${color};color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;display:inline-block">${esc(raw[1])}</a></p>`;
      }
      if (raw) return `<p style="margin:0 0 16px">${esc(raw[1])}</p>`; // non-http links are dropped, label kept
      return `<p style="margin:0 0 16px">${fill(esc(p), v, true).replace(/\n/g, "<br>")}</p>`;
    })
    .join("\n");
  const pre = t.preheader ? `<div style="display:none;max-height:0;overflow:hidden">${esc(fill(t.preheader, v))}</div>` : "";
  const html = `<!doctype html><html><body style="margin:0;background:#f5f4ef"><div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.6;color:#13150f;max-width:520px;margin:0 auto;padding:32px 24px">${pre}${body}</div></body></html>`;
  return { subject: fill(t.subject ?? "", v), text, html };
}

export type MessagePurpose = "message" | "card_update_link" | "auth_link" | "final";

/**
 * Which template to use. The engine may turn a reminder into a card update
 * or authentication request, in which case the matching template wins over
 * the one the sequence step named. Then the customer's language, then English.
 */
export function chooseTemplate<T extends { key: string; channel: string; locale: string }>(
  templates: T[],
  o: { purpose: MessagePurpose; channel: TemplateDef["channel"]; stepTemplateKey?: string | null; locale?: string | null },
): T | undefined {
  const byPurpose: Record<MessagePurpose, string | undefined> = { card_update_link: "tpl_update", auth_link: "tpl_sca", final: "tpl_final", message: undefined };
  const preferred = byPurpose[o.purpose] ?? o.stepTemplateKey ?? (o.channel === "sms" ? "tpl_sms" : o.channel === "whatsapp" ? "tpl_whatsapp" : "tpl_failed_friendly");
  const lang = (o.locale ?? "en").slice(0, 2).toLowerCase();
  const sameChannel = templates.filter((t) => t.channel === o.channel);
  const exact = sameChannel.find((t) => t.key === preferred);
  if (exact && exact.locale === lang) return exact;
  // A translated sibling: same purpose, customer's language (e.g. tpl_failed_es for tpl_failed_friendly)
  const translated = lang !== "en" ? sameChannel.find((t) => t.locale === lang && (t.key.startsWith(preferred.replace(/_friendly$/, "")) || (preferred === "tpl_failed_friendly" && t.key.startsWith("tpl_failed")))) : undefined;
  return translated ?? exact ?? sameChannel.find((t) => t.locale === "en") ?? sameChannel[0];
}
