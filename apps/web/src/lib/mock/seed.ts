import type {
  AuditLog, Customer, ExpiringCard, FailedPayment, Integration, Sequence, Settings, Template, WebhookEvent,
} from "../types";
import { buildPlan, executeJob, ingestEvents, markLost, markRecovered, type Rng } from "../core/engine";
import { classifyDecline } from "../core/declines";
import { DEFAULT_POLICY } from "../core/decision/types";

// Deterministic mock data so every reload of localhost looks the same.
export function mulberry32(seed: number): Rng {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const iso = (d: number) => new Date(d).toISOString();

const FIRST = ["Olivia", "Liam", "Aarav", "Sofia", "Noah", "Mia", "Lucas", "Priya", "Ethan", "Chloe", "Mateo", "Hana", "Jack", "Zara", "Leo", "Isla", "Arjun", "Emma", "Kai", "Ava", "Rohan", "Grace", "Felix", "Lena", "Omar", "Maya", "Hugo", "Nora", "Ravi", "Ella", "Theo", "Anika", "Max", "Ruby", "Diego", "Sakura", "Finn", "Leila", "Oscar", "Amara"];
const LAST = ["Nguyen", "Patel", "Müller", "García", "Smith", "Kim", "Rossi", "Silva", "Brown", "Tanaka", "Wilson", "Sharma", "Dubois", "Taylor", "Costa", "Anderson", "Okafor", "Martin", "Lopez", "Chen", "Walker", "Iyer", "Schmidt", "Moreau", "Reid"];
const COMPANIES = ["Loomly", "Fieldnote", "Paperplane", "Brightwave", "Kitestack", "Quillpad", "Harbor Labs", "Mintform", "Orbitly", "Tandem HQ", "Sprout & Co", "Nimbus", "Lumen", "Arcway", "Pixelfox", "Driftwood", "Cobalt", "Wren Studio"];
const REGIONS: { country: string; tz: string; currency: string; locale: string; phone: string; w: number }[] = [
  { country: "US", tz: "America/New_York", currency: "USD", locale: "en-US", phone: "+1 415", w: 34 },
  { country: "US", tz: "America/Los_Angeles", currency: "USD", locale: "en-US", phone: "+1 310", w: 12 },
  { country: "AU", tz: "Australia/Sydney", currency: "AUD", locale: "en-AU", phone: "+61 4", w: 14 },
  { country: "GB", tz: "Europe/London", currency: "GBP", locale: "en-GB", phone: "+44 7", w: 11 },
  { country: "DE", tz: "Europe/Berlin", currency: "EUR", locale: "de-DE", phone: "+49 15", w: 8 },
  { country: "FR", tz: "Europe/Paris", currency: "EUR", locale: "fr-FR", phone: "+33 6", w: 5 },
  { country: "IN", tz: "Asia/Kolkata", currency: "INR", locale: "en-IN", phone: "+91 98", w: 7 },
  { country: "CA", tz: "America/Toronto", currency: "CAD", locale: "en-CA", phone: "+1 647", w: 5 },
  { country: "BR", tz: "America/Sao_Paulo", currency: "BRL", locale: "pt-BR", phone: "+55 11", w: 4 },
  { country: "NZ", tz: "Pacific/Auckland", currency: "NZD", locale: "en-NZ", phone: "+64 21", w: 3 },
];
const PLANS = [
  { name: "Starter · monthly", usd: 1900, w: 30 },
  { name: "Pro · monthly", usd: 4900, w: 34 },
  { name: "Team · monthly", usd: 14900, w: 20 },
  { name: "Business · monthly", usd: 39900, w: 9 },
  { name: "Pro · annual", usd: 49000, w: 7 },
];
const CODES: { code: string; w: number }[] = [
  { code: "insufficient_funds", w: 32 }, { code: "generic_decline", w: 16 }, { code: "do_not_honor", w: 9 },
  { code: "expired_card", w: 14 }, { code: "authentication_required", w: 8 }, { code: "try_again_later", w: 5 },
  { code: "processing_error", w: 3 }, { code: "incorrect_number", w: 3 }, { code: "card_velocity_exceeded", w: 2 },
  { code: "lost_card", w: 3 }, { code: "stolen_card", w: 1 }, { code: "fraudulent", w: 1 }, { code: "card_not_supported", w: 2 },
  { code: "unknown_bank_reason", w: 1 },
];
export const FX: Record<string, number> = { USD: 1, AUD: 0.66, GBP: 1.27, EUR: 1.08, INR: 0.012, CAD: 0.73, BRL: 0.19, NZD: 0.6 };
const PRICE_FACTOR: Record<string, number> = { USD: 1, AUD: 1.5, GBP: 0.8, EUR: 0.92, INR: 80, CAD: 1.35, BRL: 5, NZD: 1.6 };

function pick<T extends { w: number }>(rng: Rng, arr: T[]): T {
  const total = arr.reduce((s, a) => s + a.w, 0);
  let r = rng() * total;
  for (const a of arr) if ((r -= a.w) <= 0) return a;
  return arr[arr.length - 1];
}
const pickU = <T,>(rng: Rng, arr: T[]) => arr[Math.floor(rng() * arr.length)];
const brands = ["visa", "visa", "visa", "mastercard", "mastercard", "amex", "discover"] as const;

export function makeCustomer(rng: Rng, i: number): Customer {
  const r = pick(rng, REGIONS);
  const first = pickU(rng, FIRST);
  const last = pickU(rng, LAST);
  const company = rng() < 0.6 ? pickU(rng, COMPANIES) : undefined;
  const handle = `${first}.${last}`.toLowerCase().normalize("NFD").replace(/[^a-z.]/g, "");
  return {
    id: `cus_${(10_000 + i * 37).toString(36)}${Math.floor(rng() * 1e6).toString(36)}`,
    name: `${first} ${last}`,
    email: company ? `${first.toLowerCase()}@${company.toLowerCase().replace(/[^a-z]/g, "")}.io` : `${handle}@example.com`,
    phone: `${r.phone}${String(Math.floor(rng() * 1e7)).padStart(7, "0")}`.replace(/(\d{3})(\d{4})$/, " $1 $2"),
    company,
    country: r.country,
    locale: r.locale,
    timezone: r.tz,
    ltv: Math.round(20_000 + rng() * 380_000),
    tenureMonths: 1 + Math.floor(rng() * 40),
    priorFailures12m: rng() < 0.7 ? 0 : 1 + Math.floor(rng() * 3),
    openDispute: false,
    doNotContact: false,
    consent: { email: true, sms: rng() < 0.7, whatsapp: rng() < 0.35 },
  };
}

export function seedSequences(now: number): Sequence[] {
  return [
    {
      id: "seq_default", name: "Smart recovery", description: "Default 21-day plan: decline-aware retries plus 4 friendly reminders.",
      isDefault: true, active: true, appliesTo: ["SOFT", "UNKNOWN"], endAction: "cancel", updatedAt: iso(now - 6 * DAY),
      stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 },
      steps: [
        { id: "s1", day: 0, type: "email", label: "Friendly heads-up", templateId: "tpl_failed_friendly" },
        { id: "s2", day: 2, type: "retry", label: "Smart retry #1", smart: true },
        { id: "s3", day: 3, type: "email", label: "Second reminder", templateId: "tpl_second" },
        { id: "s4", day: 6, type: "retry", label: "Smart retry #2 (payday-aware)", smart: true },
        { id: "s5", day: 7, type: "email", label: "Update your card", templateId: "tpl_update" },
        { id: "s6", day: 7, type: "sms", label: "SMS nudge", templateId: "tpl_sms" },
        { id: "s7", day: 12, type: "retry", label: "Smart retry #3", smart: true },
        { id: "s8", day: 14, type: "final", label: "Final notice before access pauses", templateId: "tpl_final" },
        { id: "s9", day: 21, type: "retry", label: "Final retry", smart: true },
      ],
    },
    {
      id: "seq_hard", name: "Card update first", description: "Hard & fraud declines: no blind retries. The card update link goes out on every channel.",
      isDefault: false, active: true, appliesTo: ["HARD", "FRAUD"], endAction: "unpaid", updatedAt: iso(now - 12 * DAY),
      stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 },
      steps: [
        { id: "h1", day: 0, type: "email", label: "Your card needs updating", templateId: "tpl_update" },
        { id: "h2", day: 1, type: "sms", label: "SMS with secure link", templateId: "tpl_sms" },
        { id: "h3", day: 3, type: "email", label: "Second reminder", templateId: "tpl_second" },
        { id: "h4", day: 6, type: "whatsapp", label: "WhatsApp reminder", templateId: "tpl_whatsapp" },
        { id: "h5", day: 10, type: "email", label: "Update your card", templateId: "tpl_update" },
        { id: "h6", day: 14, type: "final", label: "Final notice", templateId: "tpl_final" },
      ],
    },
    {
      id: "seq_sca", name: "SCA / 3DS authentication", description: "Send the hosted payment page so customers can authenticate with their bank.",
      isDefault: false, active: true, appliesTo: ["AUTH_REQUIRED"], endAction: "unpaid", updatedAt: iso(now - 20 * DAY),
      stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 },
      steps: [
        { id: "a1", day: 0, type: "email", label: "Confirm your payment", templateId: "tpl_sca" },
        { id: "a2", day: 2, type: "sms", label: "SMS authentication link", templateId: "tpl_sms" },
        { id: "a3", day: 4, type: "email", label: "Reminder to authenticate", templateId: "tpl_sca" },
        { id: "a4", day: 9, type: "final", label: "Final notice", templateId: "tpl_final" },
      ],
    },
    {
      id: "seq_vip", name: "High-value accounts", description: "Invoices over $300: slower cadence, personal tone, Slack alert to account owner.",
      isDefault: false, active: false, appliesTo: ["SOFT", "HARD", "AUTH_REQUIRED", "UNKNOWN"], minAmount: 30000, endAction: "pause", updatedAt: iso(now - 2 * DAY),
      stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 },
      steps: [
        { id: "v1", day: 0, type: "email", label: "Personal note from founder", templateId: "tpl_failed_friendly" },
        { id: "v2", day: 3, type: "retry", label: "Smart retry #1", smart: true },
        { id: "v3", day: 5, type: "email", label: "Check-in", templateId: "tpl_second" },
        { id: "v4", day: 10, type: "retry", label: "Smart retry #2", smart: true },
        { id: "v5", day: 18, type: "final", label: "Final notice", templateId: "tpl_final" },
        { id: "v6", day: 28, type: "retry", label: "Final retry", smart: true },
      ],
    },
  ];
}

export function seedTemplates(now: number): Template[] {
  const t = (d: number) => iso(now - d * DAY);
  return [
    {
      id: "tpl_failed_friendly", name: "Payment failed (friendly)", channel: "email", locale: "en", tone: "friendly", updatedAt: t(4),
      subject: "Quick heads-up about your {{plan_name}} payment",
      preheader: "Nothing is lost. It takes 30 seconds to fix.",
      body: "Hi {{customer.first_name}},\n\nWe tried to charge {{amount}} for your {{plan_name}} subscription, but your bank declined it. These things happen, and often it's just a temporary hiccup.\n\nYou can update your card in about 30 seconds:\n\n[Update payment method]({{update_link}})\n\nWe'll automatically try again in a couple of days, so if you've already sorted it, there's nothing else to do.\n\nThanks for being with us,\n{{merchant.name}}",
      stats: { sent: 1284, openRate: 0.68, clickRate: 0.31, recoveryRate: 0.22 },
    },
    {
      id: "tpl_second", name: "Second reminder", channel: "email", locale: "en", tone: "neutral", updatedAt: t(9),
      subject: "Your {{plan_name}} payment is still outstanding",
      preheader: "Update your card to keep your account active.",
      body: "Hi {{customer.first_name}},\n\nJust following up. Your payment of {{amount}} still hasn't gone through. To keep your {{merchant.name}} account running smoothly, please update your payment details:\n\n[Update payment method]({{update_link}})\n\nQuestions? Just reply to this email.\n\n{{merchant.name}}",
      stats: { sent: 942, openRate: 0.61, clickRate: 0.24, recoveryRate: 0.17 },
    },
    {
      id: "tpl_update", name: "Card needs updating", channel: "email", locale: "en", tone: "neutral", updatedAt: t(2),
      subject: "Action needed: update your card for {{merchant.name}}",
      preheader: "Your card ending {{card.last4}} can't be charged.",
      body: "Hi {{customer.first_name}},\n\nThe card ending in {{card.last4}} can no longer be charged for your {{plan_name}} plan ({{amount}}).\n\n[Add a new card]({{update_link}})\n\nThe link opens a secure page hosted by our payment provider. We never see your card details.\n\n{{merchant.name}}",
      stats: { sent: 811, openRate: 0.66, clickRate: 0.35, recoveryRate: 0.28 },
    },
    {
      id: "tpl_final", name: "Final notice", channel: "email", locale: "en", tone: "urgent", updatedAt: t(14),
      subject: "Last chance: your {{merchant.name}} access pauses in 7 days",
      preheader: "Update your card to keep everything as it is.",
      body: "Hi {{customer.first_name}},\n\nWe've been unable to collect {{amount}} for your {{plan_name}} subscription. Unless the payment goes through, your access will pause on {{pause_date}}.\n\n[Update payment method]({{update_link}})\n\nIf you meant to cancel, no action is needed.\n\n{{merchant.name}}",
      stats: { sent: 402, openRate: 0.72, clickRate: 0.29, recoveryRate: 0.19 },
    },
    {
      id: "tpl_sca", name: "Authenticate your payment (SCA)", channel: "email", locale: "en", tone: "neutral", updatedAt: t(20),
      subject: "Your bank needs you to confirm a payment",
      preheader: "One tap to approve {{amount}}.",
      body: "Hi {{customer.first_name}},\n\nYour bank requires an extra security check before we can process {{amount}} for {{plan_name}}.\n\n[Confirm payment]({{update_link}})\n\nThis takes a few seconds and is handled securely by your bank.\n\n{{merchant.name}}",
      stats: { sent: 233, openRate: 0.74, clickRate: 0.48, recoveryRate: 0.41 },
    },
    {
      id: "tpl_expiring", name: "Card expiring soon (pre-dunning)", channel: "email", locale: "en", tone: "friendly", updatedAt: t(30),
      subject: "Your card ending {{card.last4}} expires soon",
      preheader: "Avoid any interruption to {{plan_name}}.",
      body: "Hi {{customer.first_name}},\n\nThe card on file for your {{plan_name}} subscription expires at the end of {{card.exp}}. Add a new one now so there's no interruption:\n\n[Update card]({{update_link}})\n\n{{merchant.name}}",
      stats: { sent: 516, openRate: 0.59, clickRate: 0.27, recoveryRate: 0.33 },
    },
    {
      id: "tpl_sms", name: "SMS reminder", channel: "sms", locale: "en", tone: "neutral", updatedAt: t(5),
      body: "{{merchant.name}}: your payment of {{amount}} didn't go through. Update your card securely: {{short_link}} Reply STOP to opt out.",
      stats: { sent: 377, openRate: 0.97, clickRate: 0.22, recoveryRate: 0.14 },
    },
    {
      id: "tpl_whatsapp", name: "WhatsApp reminder", channel: "whatsapp", locale: "en", tone: "friendly", updatedAt: t(11),
      body: "Hi {{customer.first_name}} 👋 Your {{merchant.name}} payment of {{amount}} couldn't be processed. You can update your card here: {{short_link}}",
      stats: { sent: 141, openRate: 0.93, clickRate: 0.38, recoveryRate: 0.24 },
    },
    {
      id: "tpl_failed_es", name: "Pago fallido (amigable)", channel: "email", locale: "es", tone: "friendly", updatedAt: t(18),
      subject: "Un aviso rápido sobre tu pago de {{plan_name}}",
      preheader: "Solo toma 30 segundos solucionarlo.",
      body: "Hola {{customer.first_name}},\n\nIntentamos cobrar {{amount}} por tu suscripción {{plan_name}}, pero tu banco lo rechazó.\n\n[Actualizar método de pago]({{update_link}})\n\nVolveremos a intentarlo automáticamente en unos días.\n\n{{merchant.name}}",
      stats: { sent: 88, openRate: 0.64, clickRate: 0.29, recoveryRate: 0.2 },
    },
    {
      id: "tpl_failed_de", name: "Zahlung fehlgeschlagen", channel: "email", locale: "de", tone: "neutral", updatedAt: t(18),
      subject: "Kurzer Hinweis zu deiner {{plan_name}}-Zahlung",
      preheader: "In 30 Sekunden erledigt.",
      body: "Hallo {{customer.first_name}},\n\nwir konnten {{amount}} für dein {{plan_name}}-Abo nicht einziehen.\n\n[Zahlungsmethode aktualisieren]({{update_link}})\n\nWir versuchen es in ein paar Tagen automatisch erneut.\n\n{{merchant.name}}",
      stats: { sent: 64, openRate: 0.66, clickRate: 0.26, recoveryRate: 0.18 },
    },
  ];
}

export function pickSequence(seqs: Sequence[], category: string, amountUsd: number): Sequence {
  const vip = seqs.find((s) => s.active && s.minAmount && amountUsd * 100 >= s.minAmount && s.appliesTo.includes(category as never));
  if (vip) return vip;
  return seqs.find((s) => s.active && !s.minAmount && s.appliesTo.includes(category as never)) ?? seqs.find((s) => s.isDefault)!;
}

const FATE: Record<string, number> = { SOFT: 0.74, UNKNOWN: 0.55, HARD: 0.58, AUTH_REQUIRED: 0.66, FRAUD: 0.4 };

export function seedPayments(rng: Rng, now: number, seqs: Sequence[]): FailedPayment[] {
  const out: FailedPayment[] = [];
  const N = 186;
  for (let i = 0; i < N; i++) {
    const customer = makeCustomer(rng, i);
    const region = REGIONS.find((r) => r.tz === customer.timezone)!;
    const plan = pick(rng, PLANS);
    const code = pick(rng, CODES).code;
    const info = classifyDecline(code);
    // more failures near month start (renewal spike)
    const ageDays = Math.pow(rng(), 1.15) * 92;
    const failedAt = now - ageDays * DAY - Math.floor(rng() * 8) * 3_600_000;
    const amount = Math.round((plan.usd * PRICE_FACTOR[region.currency]) / 100) * 100;
    const seq = pickSequence(seqs, info.category, plan.usd / 100);
    const p: FailedPayment = {
      id: `fp_${(1000 + i).toString(36)}${Math.floor(rng() * 1e5).toString(36)}`,
      invoiceId: `in_1Q${Math.floor(rng() * 1e10).toString(36).toUpperCase()}${i}`,
      provider: "stripe",
      customer,
      plan: plan.name,
      amount,
      currency: region.currency,
      declineCode: code,
      category: info.category,
      failedAt: iso(failedAt),
      status: "active",
      sequenceId: seq.id,
      card: { brand: pickU(rng, [...brands]), last4: String(1000 + Math.floor(rng() * 8999)), expMonth: 1 + Math.floor(rng() * 12), expYear: 2027 + Math.floor(rng() * 3), funding: rng() < 0.08 ? "prepaid" : rng() < 0.45 ? "debit" : "credit" },
      subscriptionStatus: "past_due",
      attempts: 0,
      messagesSent: 0,
      events: [],
      jobs: [],
    };
    p.jobs = buildPlan(p, seq);
    p.events = ingestEvents(p, seq.name, p.jobs, `evt_1Q${Math.floor(rng() * 1e12).toString(36)}`);
    const willRecover = rng() < FATE[info.category];
    const pastJobs = p.jobs.filter((j) => new Date(j.runAt).getTime() < now);
    const recoverAt = willRecover ? Math.floor(rng() * Math.min(pastJobs.length, 6)) : -1;
    let done = false;
    pastJobs.forEach((job, idx) => {
      if (done) return;
      const res = executeJob(p, job, rng, new Date(job.runAt), idx === recoverAt ? "success" : "fail");
      p.events.push(...res.events);
      if (res.recovered) {
        markRecovered(p, new Date(new Date(job.runAt).getTime() + 55 * 60_000), res.channel ?? "email");
        done = true;
      }
    });
    if (!done) {
      // organic recoveries (customer paid in-app on their own)
      if (willRecover && pastJobs.length > 0 && rng() < 0.15) {
        markRecovered(p, new Date(failedAt + (1 + rng() * 4) * DAY), "organic", "invoice.paid, customer paid directly");
      } else if (p.jobs.every((j) => j.status !== "scheduled")) {
        markLost(p, new Date(new Date(p.jobs[p.jobs.length - 1].runAt).getTime() + DAY), seq.endAction);
      } else if (rng() < 0.04) {
        p.status = "paused";
        p.events.push({ id: `ev_pause_${i}`, at: iso(Math.min(now - 3600_000, failedAt + 2 * DAY)), type: "paused", title: "Sequence paused", detail: "Paused by Maya (support): customer on a call", result: "warning", actor: "Maya Chen" });
      }
    }
    p.events.sort((a, b) => a.at.localeCompare(b.at));
    out.push(p);
  }
  return out.sort((a, b) => b.failedAt.localeCompare(a.failedAt));
}

export function seedExpiring(rng: Rng, now: number): ExpiringCard[] {
  const out: ExpiringCard[] = [];
  for (let i = 0; i < 38; i++) {
    const customer = makeCustomer(rng, 500 + i);
    const region = REGIONS.find((r) => r.tz === customer.timezone)!;
    const plan = pick(rng, PLANS);
    const daysLeft = Math.floor(rng() * 45) + 1;
    const exp = new Date(now + daysLeft * DAY);
    const remindersSent = [30, 14, 7].filter((d) => daysLeft <= d);
    const updated = rng() < 0.22;
    out.push({
      id: `exp_${i}${Math.floor(rng() * 1e5).toString(36)}`,
      customer,
      card: { brand: pickU(rng, [...brands]), last4: String(1000 + Math.floor(rng() * 8999)), expMonth: exp.getUTCMonth() + 1, expYear: exp.getUTCFullYear() },
      mrr: Math.round((plan.usd * PRICE_FACTOR[region.currency]) / 100) * 100,
      currency: region.currency,
      daysLeft,
      remindersSent,
      status: updated ? "updated" : remindersSent.length ? "reminded" : "pending",
      autoUpdaterEligible: rng() < 0.4,
    });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function seedIntegrations(now: number): Integration[] {
  const c = (d: number) => iso(now - d * DAY);
  return [
    { id: "stripe", name: "Stripe", category: "billing", status: "connected", description: "Connect OAuth · webhooks · retries via invoices.pay · Billing Portal links", region: "Global", accent: "#635bff", account: "acct_1NwXYZ · Northwind Labs", connectedAt: c(64) },
    { id: "paddle", name: "Paddle Billing", category: "billing", status: "available", description: "Merchant of Record. Runs in messaging-only mode because Paddle owns retries.", region: "Global", accent: "#ffdd35" },
    { id: "chargebee", name: "Chargebee", category: "billing", status: "available", description: "Collect-payment API + hosted card-update pages.", region: "Global", accent: "#ff7846" },
    { id: "recurly", name: "Recurly", category: "billing", status: "available", description: "Invoice collection + hosted billing-info page.", region: "Global", accent: "#6b3fa0" },
    { id: "braintree", name: "Braintree", category: "billing", status: "available", description: "Retry charges and drop-in card update.", region: "US · EU · AU", accent: "#1f1f1f" },
    { id: "paypal", name: "PayPal Subscriptions", category: "billing", status: "available", description: "Messaging + funding update links. Limited retry control.", region: "Global", accent: "#003087" },
    { id: "lemonsqueezy", name: "Lemon Squeezy", category: "billing", status: "available", description: "Indie-friendly MoR. Update-payment URL from subscription.", region: "Global", accent: "#ffc233" },
    { id: "shopify", name: "Shopify Subscriptions", category: "billing", status: "coming_soon", description: "Recharge, Loop, Skio and native Shopify subscriptions.", region: "Global", accent: "#95bf47" },
    { id: "gocardless", name: "GoCardless", category: "billing", status: "coming_soon", description: "BECS, SEPA and Bacs direct debit failures.", region: "AU · EU · UK", accent: "#1c1b18" },
    { id: "razorpay", name: "Razorpay", category: "billing", status: "coming_soon", description: "UPI AutoPay & e-NACH mandates, RBI-compliant reminders.", region: "India", accent: "#3395ff" },
    { id: "postmark", name: "Postmark", category: "messaging", status: "connected", description: "Transactional email from billing.northwind.io", accent: "#ffde00", account: "Server · RetryHawk-Prod", connectedAt: c(60) },
    { id: "resend", name: "Resend", category: "messaging", status: "available", description: "Developer-first email API with React Email.", accent: "#111111" },
    { id: "ses", name: "Amazon SES", category: "messaging", status: "available", description: "High-volume, low-cost email sending.", accent: "#ff9900" },
    { id: "twilio", name: "Twilio SMS", category: "messaging", status: "connected", description: "SMS with 10DLC / alphanumeric sender rules per country.", accent: "#f22f46", account: "+1 (415) 555-0134 · AU alpha 'Northwind'", connectedAt: c(30) },
    { id: "whatsapp", name: "WhatsApp Business", category: "messaging", status: "available", description: "Pre-approved templates via Meta Cloud API / 360dialog.", accent: "#25d366" },
    { id: "slack", name: "Slack", category: "alerts", status: "connected", description: "Real-time recovered & high-value failure alerts.", accent: "#4a154b", account: "#revenue-alerts", connectedAt: c(40) },
    { id: "teams", name: "Microsoft Teams", category: "alerts", status: "available", description: "Channel alerts and weekly digest.", accent: "#5059c9" },
    { id: "discord", name: "Discord", category: "alerts", status: "available", description: "Webhook alerts for indie teams.", accent: "#5865f2" },
    { id: "hubspot", name: "HubSpot", category: "crm", status: "available", description: "Sync at-risk status, create tasks for high-value accounts.", accent: "#ff7a59" },
    { id: "salesforce", name: "Salesforce", category: "crm", status: "available", description: "At-risk flags on Accounts and Opportunities.", accent: "#00a1e0" },
    { id: "attio", name: "Attio", category: "crm", status: "available", description: "Lists and attributes for failed-payment status.", accent: "#1a1a1a" },
    { id: "intercom", name: "Intercom", category: "support", status: "available", description: "Payment status in the inbox + in-chat reminders.", accent: "#1f8ded" },
    { id: "zendesk", name: "Zendesk", category: "support", status: "available", description: "Show recovery timeline inside tickets.", accent: "#03363d" },
    { id: "segment", name: "Segment", category: "analytics", status: "available", description: "Stream recovery events to your warehouse.", accent: "#52bd94" },
    { id: "posthog", name: "PostHog", category: "analytics", status: "available", description: "Product analytics events for dunning flows.", accent: "#f54e00" },
    { id: "chartmogul", name: "ChartMogul", category: "analytics", status: "available", description: "Export recovered revenue to MRR reports.", accent: "#2b77ff" },
    { id: "zapier", name: "Zapier", category: "automation", status: "available", description: "Trigger zaps on failure, recovery and churn.", accent: "#ff4f00" },
    { id: "make", name: "Make", category: "automation", status: "available", description: "Visual automation scenarios.", accent: "#6d00cc" },
    { id: "n8n", name: "n8n", category: "automation", status: "available", description: "Self-hosted workflow automation.", accent: "#ea4b71" },
  ];
}

export function seedWebhooks(payments: FailedPayment[], rng: Rng): WebhookEvent[] {
  const out: WebhookEvent[] = [];
  for (const p of payments.slice(0, 60)) {
    const id = p.events.find((e) => e.type === "webhook")?.detail?.match(/evt_\w+/)?.[0] ?? "evt_x";
    out.push({
      id: `wh_${p.id}`, provider: "stripe", externalId: id, type: "invoice.payment_failed", receivedAt: p.failedAt,
      status: "processed", latencyMs: 40 + Math.floor(rng() * 160), paymentId: p.id,
      payload: { id, type: "invoice.payment_failed", data: { object: { id: p.invoiceId, customer: p.customer.id, amount_due: p.amount, currency: p.currency.toLowerCase(), last_finalization_error: null, charge: { failure_code: p.declineCode } } } },
    });
    if (p.status === "recovered" && p.recoveredAt) {
      out.push({
        id: `wh_paid_${p.id}`, provider: "stripe", externalId: `evt_1Q${Math.floor(rng() * 1e12).toString(36)}`, type: "invoice.paid", receivedAt: p.recoveredAt,
        status: "processed", latencyMs: 30 + Math.floor(rng() * 120), paymentId: p.id,
        payload: { type: "invoice.paid", data: { object: { id: p.invoiceId, amount_paid: p.amount, currency: p.currency.toLowerCase() } } },
      });
    }
  }
  // a couple of interesting ones
  out.push({ id: "wh_dupe1", provider: "stripe", externalId: out[2]?.externalId ?? "evt_dupe", type: "invoice.payment_failed", receivedAt: new Date(new Date(out[2]?.receivedAt ?? Date.now()).getTime() + 4000).toISOString(), status: "duplicate", latencyMs: 8, paymentId: out[2]?.paymentId, payload: { note: "Duplicate delivery, ignored by idempotency check" } });
  out.push({ id: "wh_fail1", provider: "stripe", externalId: "evt_1QbadSig", type: "customer.subscription.updated", receivedAt: new Date(Date.now() - 3 * 3600_000).toISOString(), status: "failed", latencyMs: 3, payload: { error: "Signature verification failed (timestamp outside tolerance)" } });
  return out.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

export function seedAudit(now: number): AuditLog[] {
  const a = (h: number, actor: string, action: string, entity: string, entityId: string, meta?: string): AuditLog => ({ id: `al_${h}_${entityId}`, at: iso(now - h * 3600_000), actor, action, entity, entityId, meta });
  return [
    a(1, "Engine", "retry.attempted", "failed_payment", "fp_auto", "Smart retry #2 · insufficient_funds"),
    a(3, "Alex Rivera", "sequence.updated", "sequence", "seq_vip", "Changed final retry from day 24 → day 28"),
    a(6, "Maya Chen", "payment.paused", "failed_payment", "fp_9x2", "Customer on support call"),
    a(20, "Alex Rivera", "template.updated", "template", "tpl_update", "Edited subject line"),
    a(26, "System", "webhook.signature_failed", "webhook", "evt_1QbadSig", "Rejected: timestamp outside tolerance"),
    a(49, "Alex Rivera", "integration.connected", "integration", "twilio", "SMS sender +1 415 555 0134"),
    a(72, "Alex Rivera", "team.invited", "user", "usr_jordan", "jordan@northwind.io as viewer"),
    a(140, "Alex Rivera", "settings.updated", "settings", "retry", "Retry mode → RetryHawk owns retries"),
    a(400, "Alex Rivera", "domain.verified", "sending_domain", "billing.northwind.io", "SPF, DKIM, DMARC passing"),
    a(1500, "Alex Rivera", "integration.connected", "integration", "stripe", "Stripe Connect · read_write"),
  ];
}

export function seedSettings(now: number): Settings {
  return {
    merchant: { name: "Northwind Labs", country: "AU", currency: "USD", timezone: "Australia/Sydney", plan: "growth" },
    branding: { brandName: "Northwind", primary: "#1d5b3a", accent: "#c6f16b", supportEmail: "billing@northwind.io", logoText: "Northwind" },
    sendingDomain: {
      domain: "billing.northwind.io",
      status: "verified",
      records: [
        { type: "TXT", host: "billing.northwind.io", value: "v=spf1 include:spf.mtasv.net ~all", status: "verified" },
        { type: "TXT", host: "rv1._domainkey.billing.northwind.io", value: "k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC…", status: "verified" },
        { type: "CNAME", host: "rvbounce.billing.northwind.io", value: "pm.mtasv.net", status: "verified" },
        { type: "TXT", host: "_dmarc.northwind.io", value: "v=DMARC1; p=quarantine; rua=mailto:dmarc@northwind.io", status: "verified" },
      ],
    },
    retry: { mode: "own", providerRetriesDetected: false, respectQuietHours: true, paydayAware: true },
    notifications: { slackChannel: "#revenue-alerts", weeklyReport: true, highValueThreshold: 30000, dailyDigest: false },
    team: [
      { id: "usr_1", name: "Alex Rivera", email: "founder@northwind.io", role: "owner", twoFactor: true, lastActive: iso(now - 600_000) },
      { id: "usr_2", name: "Maya Chen", email: "maya@northwind.io", role: "admin", twoFactor: true, lastActive: iso(now - 6 * 3600_000) },
      { id: "usr_3", name: "Jordan Reid", email: "jordan@northwind.io", role: "viewer", twoFactor: false, lastActive: iso(now - 3 * DAY), pending: true },
    ],
    apiKeys: [
      { id: "key_1", name: "Production server", prefix: "rv_live_4fK2", createdAt: iso(now - 50 * DAY), lastUsed: iso(now - 3600_000), mode: "live" },
      { id: "key_2", name: "Local dev", prefix: "rv_test_9aQx", createdAt: iso(now - 12 * DAY), lastUsed: iso(now - 2 * DAY), mode: "test" },
    ],
    testMode: true,
    onboarded: true,
    reviewPolicy: { ...DEFAULT_POLICY },
  };
}
