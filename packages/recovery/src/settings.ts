import { DEFAULT_POLICY, DEFAULT_TEMPLATES, type ReviewPolicy } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";

// Merchant settings stored as JSON on the merchant row. Every read goes
// through readSettings so missing keys always fall back to safe defaults.

export interface MerchantSettings {
  branding: { brandName: string; primary: string; accent: string; supportEmail: string; logoText: string };
  sendingDomain: { domain: string; status: "verified" | "pending" | "unverified"; records: { type: string; host: string; value: string; status: "verified" | "pending" }[] };
  notifications: { slackChannel: string; weeklyReport: boolean; highValueThreshold: number; dailyDigest: boolean };
  retry: { respectQuietHours: boolean; paydayAware: boolean };
  /** Match the Stripe account's MRR settings (Billing overview > Configure), which the API doesn't expose. */
  mrr: { recurringDiscounts: boolean; oneTimeDiscounts: boolean };
  onboarded: boolean;
}

export function defaultSettings(merchantName: string): MerchantSettings {
  const brand = merchantName.replace(/ \(dev\)$/, "");
  return {
    branding: { brandName: brand, primary: "#1d5b3a", accent: "#c6f16b", supportEmail: "", logoText: brand },
    sendingDomain: { domain: "", status: "unverified", records: [] },
    notifications: { slackChannel: "", weeklyReport: true, highValueThreshold: 30000, dailyDigest: false },
    retry: { respectQuietHours: true, paydayAware: true },
    mrr: { recurringDiscounts: true, oneTimeDiscounts: true },
    onboarded: true,
  };
}

export function readSettings(m: { name: string; settings: unknown }): MerchantSettings {
  const d = defaultSettings(m.name);
  const s = (m.settings ?? {}) as Partial<MerchantSettings>;
  return {
    branding: { ...d.branding, ...(s.branding ?? {}) },
    sendingDomain: { ...d.sendingDomain, ...(s.sendingDomain ?? {}) },
    notifications: { ...d.notifications, ...(s.notifications ?? {}) },
    retry: { ...d.retry, ...(s.retry ?? {}) },
    mrr: { ...d.mrr, ...(s.mrr ?? {}) },
    onboarded: s.onboarded ?? d.onboarded,
  };
}

export function readPolicy(m: { reviewPolicy: unknown }): ReviewPolicy {
  return { ...DEFAULT_POLICY, ...((m.reviewPolicy as Partial<ReviewPolicy> | null) ?? {}) };
}

/** Give a merchant the default templates they don't have yet. Never overwrites edits. */
export async function ensureDefaultTemplates(merchantId: string) {
  await prisma().template.createMany({
    data: DEFAULT_TEMPLATES.map((t) => ({ merchantId, key: t.key, name: t.name, channel: t.channel, locale: t.locale, tone: t.tone, subject: t.subject ?? null, preheader: t.preheader ?? null, body: t.body })),
    skipDuplicates: true,
  });
}
