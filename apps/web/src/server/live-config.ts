import "server-only";
import { DEFAULT_SEQUENCE_STEPS, renderTemplate, type PlanStep, type ReviewPolicy } from "@retryhawk/core";
import { prisma, type Prisma } from "@retryhawk/db";
import { appUrl, ensureDefaultTemplates, readPolicy, readSettings, sendMessage, type MerchantSettings } from "@retryhawk/recovery";
import type { AuditLog, DeclineCategory, Sequence, SequenceStep, Settings, Template } from "@/lib/types";
import { requireMerchant, requireWriter } from "./session";
import { accountScope } from "./scope";

// Live (database) versions of the configuration screens: sequences,
// templates, settings and the audit log. Same shapes as the demo store, so
// the pages don't change. Every write is validated and audited.

const json = (v: unknown) => v as Prisma.InputJsonValue;
const CATEGORIES: DeclineCategory[] = ["SOFT", "HARD", "AUTH_REQUIRED", "FRAUD", "UNKNOWN"];
const STEP_TYPES = ["retry", "email", "sms", "whatsapp", "final"] as const;

async function merchant() {
  return (await requireMerchant()).merchant;
}

async function audit(merchantId: string, action: string, entity: string, entityId: string, meta?: string) {
  const actor = (await requireMerchant()).user.name;
  await prisma().auditLog.create({ data: { merchantId, actor, action, entity, entityId, meta } });
}

class ValidationError extends Error {}
const must = (ok: unknown, message: string) => {
  if (!ok) throw new ValidationError(message);
};

/* --------------------------------- Sequences -------------------------------- */

type SeqRow = Prisma.SequenceGetPayload<object>;

async function sequenceStats(_merchantId: string) {
  const sc = await accountScope();
  const rows = await prisma().failedPayment.groupBy({ by: ["sequenceId", "status"], where: sc.payments, _count: true, _sum: { recoveredAmountMinor: true } });
  const map = new Map<string, Sequence["stats"]>();
  for (const r of rows) {
    if (!r.sequenceId) continue;
    const s = map.get(r.sequenceId) ?? { enrolled: 0, recovered: 0, recoveredAmount: 0 };
    s.enrolled += r._count;
    if (r.status === "recovered") {
      s.recovered += r._count;
      s.recoveredAmount += r._sum.recoveredAmountMinor ?? 0;
    }
    map.set(r.sequenceId, s);
  }
  return map;
}

function toSequence(s: SeqRow, stats?: Sequence["stats"]): Sequence {
  return {
    id: s.id,
    name: s.name,
    description: s.description ?? "",
    isDefault: s.isDefault,
    active: s.active,
    appliesTo: s.appliesTo as DeclineCategory[],
    minAmount: s.minAmountUsd != null ? s.minAmountUsd * 100 : undefined,
    steps: s.steps as unknown as SequenceStep[],
    endAction: s.endAction as Sequence["endAction"],
    stats: stats ?? { enrolled: 0, recovered: 0, recoveredAmount: 0 },
    updatedAt: s.updatedAt.toISOString(),
  };
}

export async function liveSequences(): Promise<Sequence[]> {
  const m = await merchant();
  const [rows, stats] = await Promise.all([prisma().sequence.findMany({ where: { merchantId: m.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }), sequenceStats(m.id)]);
  return rows.map((s) => toSequence(s, stats.get(s.id)));
}

export async function liveSequence(id: string): Promise<Sequence | null> {
  const m = await merchant();
  const s = await prisma().sequence.findFirst({ where: { id, merchantId: m.id } });
  return s ? toSequence(s, (await sequenceStats(m.id)).get(s.id)) : null;
}

function cleanSteps(steps: SequenceStep[]): PlanStep[] {
  must(Array.isArray(steps) && steps.length > 0, "A sequence needs at least one step.");
  must(steps.length <= 30, "A sequence can have at most 30 steps.");
  return steps
    .map((st) => {
      must(STEP_TYPES.includes(st.type), `Unknown step type "${st.type}".`);
      must(Number.isInteger(st.day) && st.day >= 0 && st.day <= 60, "Step days must be whole numbers from 0 to 60.");
      must(typeof st.label === "string" && st.label.trim().length > 0, "Every step needs a label.");
      return { id: String(st.id || `st_${Math.random().toString(36).slice(2, 8)}`), day: st.day, type: st.type, label: st.label.trim().slice(0, 80), templateId: st.type === "retry" ? undefined : st.templateId, smart: st.type === "retry" ? !!st.smart : undefined };
    })
    .sort((a, b) => a.day - b.day);
}

export async function liveSaveSequence(id: string, s: Sequence) {
  await requireWriter();
  const m = await merchant();
  const existing = await prisma().sequence.findFirst({ where: { id, merchantId: m.id } });
  must(existing, "Sequence not found");
  must(s.name?.trim(), "Give the sequence a name.");
  must(["cancel", "pause", "unpaid"].includes(s.endAction), "Choose what happens when recovery ends.");
  const appliesTo = (s.appliesTo ?? []).filter((c) => CATEGORIES.includes(c));
  must(appliesTo.length > 0, "Pick at least one decline type for this sequence.");
  const steps = cleanSteps(s.steps);
  const templateKeys = steps.map((st) => st.templateId).filter(Boolean) as string[];
  if (templateKeys.length) {
    const found = await prisma().template.findMany({ where: { merchantId: m.id, key: { in: templateKeys } }, select: { key: true } });
    const missing = templateKeys.filter((k) => !found.some((f) => f.key === k));
    must(!missing.length, `Unknown template: ${missing[0]}`);
  }
  const db = prisma();
  await db.$transaction([
    ...(s.isDefault ? [db.sequence.updateMany({ where: { merchantId: m.id, id: { not: id } }, data: { isDefault: false } })] : []),
    db.sequence.update({
      where: { id },
      data: {
        name: s.name.trim().slice(0, 80),
        description: s.description?.slice(0, 280) ?? null,
        active: !!s.active,
        isDefault: !!s.isDefault,
        appliesTo,
        minAmountUsd: s.minAmount ? Math.round(s.minAmount / 100) : null,
        endAction: s.endAction,
        steps: json(steps),
      },
    }),
  ]);
  await audit(m.id, "sequence.updated", "sequence", id, `${s.name} (${steps.length} steps)`);
  return liveSequence(id);
}

export async function liveCreateSequence(name: string) {
  await requireWriter();
  const m = await merchant();
  const s = await prisma().sequence.create({
    data: { merchantId: m.id, name: (name || "Untitled sequence").slice(0, 80), description: "Custom sequence", isDefault: false, active: false, appliesTo: ["SOFT"], endAction: "cancel", steps: json(DEFAULT_SEQUENCE_STEPS.slice(0, 2)) },
  });
  await audit(m.id, "sequence.created", "sequence", s.id, s.name);
  return toSequence(s);
}

/* --------------------------------- Templates -------------------------------- */

type TplRow = Prisma.TemplateGetPayload<object>;

async function templateStats(merchantId: string) {
  const msgs = await prisma().message.findMany({
    where: { failedPayment: { merchantId }, templateId: { not: null }, status: "sent" },
    select: { templateId: true, openedAt: true, clickedAt: true, failedPaymentId: true, failedPayment: { select: { status: true } } },
  });
  const map = new Map<string, Template["stats"]>();
  const by = new Map<string, typeof msgs>();
  for (const m of msgs) by.set(m.templateId!, [...(by.get(m.templateId!) ?? []), m]);
  for (const [key, list] of by) {
    const payments = new Map(list.map((x) => [x.failedPaymentId, x.failedPayment.status]));
    const recovered = [...payments.values()].filter((st) => st === "recovered").length;
    map.set(key, { sent: list.length, openRate: list.filter((x) => x.openedAt).length / list.length, clickRate: list.filter((x) => x.clickedAt).length / list.length, recoveryRate: payments.size ? recovered / payments.size : 0 });
  }
  return map;
}

function toTemplate(t: TplRow, stats?: Template["stats"]): Template {
  return {
    id: t.key,
    name: t.name,
    channel: t.channel as Template["channel"],
    locale: t.locale,
    tone: t.tone as Template["tone"],
    subject: t.subject ?? undefined,
    preheader: t.preheader ?? undefined,
    body: t.body,
    updatedAt: t.updatedAt.toISOString(),
    stats: stats ?? { sent: 0, openRate: 0, clickRate: 0, recoveryRate: 0 },
  };
}

export async function liveTemplates(): Promise<Template[]> {
  const m = await merchant();
  await ensureDefaultTemplates(m.id);
  const [rows, stats] = await Promise.all([prisma().template.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: "asc" } }), templateStats(m.id)]);
  return rows.map((t) => toTemplate(t, stats.get(t.key)));
}

export async function liveTemplate(key: string) {
  const m = await merchant();
  const t = await prisma().template.findUnique({ where: { merchantId_key: { merchantId: m.id, key } } });
  return t ? toTemplate(t, (await templateStats(m.id)).get(key)) : null;
}

function cleanTemplate(t: Template) {
  must(t.name?.trim(), "Give the template a name.");
  must(["email", "sms", "whatsapp"].includes(t.channel), "Choose email, SMS or WhatsApp.");
  must(t.body?.trim(), "The message body can't be empty.");
  must(t.body.length <= 5000, "The message body is too long.");
  if (t.channel === "email") must(t.subject?.trim(), "Emails need a subject line.");
  if (t.channel !== "email") must(t.body.includes("{{update_link}}") || t.body.includes("{{short_link}}"), "Include {{short_link}} so the customer can fix their card.");
  else must(t.body.includes("{{update_link}}"), "Include {{update_link}} so the customer can fix their card.");
  return {
    name: t.name.trim().slice(0, 80),
    channel: t.channel,
    locale: (t.locale || "en").slice(0, 5),
    tone: ["friendly", "neutral", "urgent"].includes(t.tone) ? t.tone : "neutral",
    subject: t.channel === "email" ? t.subject!.trim().slice(0, 160) : null,
    preheader: t.channel === "email" ? (t.preheader?.slice(0, 160) ?? null) : null,
    body: t.body,
  };
}

export async function liveSaveTemplate(key: string, t: Template) {
  await requireWriter();
  const m = await merchant();
  const data = cleanTemplate(t);
  await prisma().template.update({ where: { merchantId_key: { merchantId: m.id, key } }, data });
  await audit(m.id, "template.updated", "template", key, data.name);
  return liveTemplate(key);
}

export async function liveCreateTemplate(t: Template) {
  await requireWriter();
  const m = await merchant();
  const data = cleanTemplate(t);
  const key = `tpl_custom_${Math.random().toString(36).slice(2, 8)}`;
  await prisma().template.create({ data: { ...data, merchantId: m.id, key } });
  await audit(m.id, "template.created", "template", key, data.name);
  return liveTemplate(key);
}

/** Send a template to the owner with sample data. Uses the real email transport if configured. */
export async function liveTestTemplate(key: string, to: string) {
  await requireWriter();
  const m = await merchant();
  const t = await prisma().template.findUnique({ where: { merchantId_key: { merchantId: m.id, key } } });
  must(t, "Template not found");
  const channel = t!.channel as "email" | "sms" | "whatsapp";
  must(channel === "email" ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) : /^\+?\d[\d\s]{6,}$/.test(to), channel === "email" ? "Enter a valid email address." : "Enter a valid phone number.");
  const s = readSettings(m);
  const brand = s.branding.brandName || m.name;
  const out = renderTemplate(
    { channel, subject: t!.subject ?? undefined, preheader: t!.preheader ?? undefined, body: t!.body },
    { customerName: "Olivia Kim", amountMinor: 4900, currency: "USD", planName: "Pro plan", cardLast4: "4242", cardExp: "12/26", merchantName: brand, updateLink: `${appUrl()}/u/example`, pauseDate: "December 16" },
    { primary: s.branding.primary },
  );
  const res = await sendMessage({ channel, to, subject: out.subject ? `[Test] ${out.subject}` : undefined, text: out.text, html: out.html, fromName: brand });
  must(res.ok, res.error ?? "Sending failed");
  await audit(m.id, "template.test_sent", "template", key, to);
  return { sent: true, to, messageId: res.providerMessageId, transport: res.transport };
}

/* --------------------------------- Settings --------------------------------- */

export async function liveSettings(): Promise<Settings> {
  const m = await merchant();
  const db = prisma();
  const [users, connection] = await Promise.all([db.user.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: "asc" } }), db.connection.findFirst({ where: { merchantId: m.id, provider: "stripe" } })]);
  const s = readSettings(m);
  return {
    merchant: { name: m.name, country: m.country, currency: m.currency, timezone: m.timezone, plan: m.plan as Settings["merchant"]["plan"] },
    branding: s.branding,
    sendingDomain: s.sendingDomain,
    retry: { mode: m.retryMode === "messaging_only" ? "messaging_only" : "own", providerRetriesDetected: connection?.providerRetriesEnabled ?? false, ...s.retry },
    notifications: s.notifications,
    team: users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role as "owner" | "admin" | "viewer", twoFactor: u.twoFactor, lastActive: (u.verifiedAt ?? u.createdAt).toISOString(), pending: !u.verifiedAt })),
    apiKeys: [],
    testMode: !process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_"),
    onboarded: s.onboarded,
    reviewPolicy: readPolicy(m),
  };
}

function cleanPolicy(p: ReviewPolicy): ReviewPolicy {
  const n = (v: unknown, min: number, max: number, label: string) => {
    const x = Number(v);
    must(Number.isFinite(x) && x >= min && x <= max, `${label} must be between ${min} and ${max}.`);
    return x;
  };
  must(["medium", "high", "critical"].includes(p.approvalFromRisk), "Choose a review risk level.");
  return {
    highValueUsd: n(p.highValueUsd, 0, 1_000_000, "The review threshold"),
    ltvProtectUsd: n(p.ltvProtectUsd, 0, 10_000_000, "The lifetime value threshold"),
    maxRetries30d: Math.round(n(p.maxRetries30d, 1, 10, "Your retry limit")),
    maxMessages: Math.round(n(p.maxMessages, 1, 12, "The reminder limit")),
    quietStartHour: Math.round(n(p.quietStartHour, 0, 23, "Quiet hours start")),
    quietEndHour: Math.round(n(p.quietEndHour, 0, 23, "Quiet hours end")),
    minConfidence: n(p.minConfidence, 0.3, 0.95, "Minimum confidence"),
    approvalFromRisk: p.approvalFromRisk,
    requireApprovalToCancel: !!p.requireApprovalToCancel,
    requireApprovalOnDispute: !!p.requireApprovalOnDispute,
    reviewTimeoutHours: Math.round(n(p.reviewTimeoutHours, 1, 168, "The review timeout")),
  };
}

export async function liveUpdateSettings(patch: Partial<Settings>) {
  const me = await requireWriter();
  const m = await merchant();
  const db = prisma();
  const current = readSettings(m);
  const next: MerchantSettings = { ...current };
  const data: Prisma.MerchantUpdateInput = {};
  const changed: string[] = [];

  if (patch.merchant) {
    must(patch.merchant.name?.trim(), "Business name can't be empty.");
    Object.assign(data, { name: patch.merchant.name.trim().slice(0, 80), country: patch.merchant.country, currency: patch.merchant.currency, timezone: patch.merchant.timezone, plan: patch.merchant.plan });
    changed.push("workspace");
  }
  if (patch.branding) {
    must(/^#[0-9a-f]{6}$/i.test(patch.branding.primary) && /^#[0-9a-f]{6}$/i.test(patch.branding.accent), "Colours must be hex values like #1d5b3a.");
    next.branding = { ...current.branding, ...patch.branding };
    changed.push("branding");
  }
  if (patch.sendingDomain) {
    next.sendingDomain = { ...current.sendingDomain, ...patch.sendingDomain };
    changed.push("sending domain");
  }
  if (patch.notifications) {
    next.notifications = { ...current.notifications, ...patch.notifications };
    changed.push("notifications");
  }
  if (patch.retry) {
    data.retryMode = patch.retry.mode === "messaging_only" ? "messaging_only" : "own";
    next.retry = { respectQuietHours: !!patch.retry.respectQuietHours, paydayAware: !!patch.retry.paydayAware };
    await db.connection.updateMany({ where: { merchantId: m.id, provider: "stripe" }, data: { providerRetriesEnabled: !!patch.retry.providerRetriesDetected } });
    changed.push("retry behaviour");
  }
  if (patch.reviewPolicy) {
    data.reviewPolicy = json(cleanPolicy(patch.reviewPolicy));
    changed.push("review rules");
  }
  if (typeof patch.onboarded === "boolean") next.onboarded = patch.onboarded;
  if (patch.team) {
    // Only the owner manages the team. Invites stay on the company's own email domain,
    // so nobody can claim a stranger's address into their workspace.
    const domain = me.user.email.split("@")[1]?.toLowerCase();
    let teamChanged = false;
    for (const u of patch.team) {
      const email = String(u.email ?? "").trim().toLowerCase();
      const role = u.role === "admin" ? "admin" : u.role === "viewer" ? "viewer" : null;
      const existing = await db.user.findFirst({ where: { merchantId: m.id, OR: [{ id: String(u.id ?? "") }, { email }] } });
      if (existing) {
        if (existing.role === u.role) continue;
        must(me.user.role === "owner", "Only the account owner can change roles.");
        must(existing.id !== me.user.id, "You can't change your own role.");
        must(existing.role !== "owner" && role !== null, "Roles can be admin or viewer.");
        await db.user.update({ where: { id: existing.id }, data: { role: role! } });
        teamChanged = true;
      } else {
        must(me.user.role === "owner", "Only the account owner can invite people.");
        must(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid email for the invite.");
        must(email.endsWith(`@${domain}`), `Invites must use your company domain (@${domain}).`);
        must(!(await db.user.findUnique({ where: { email } })), "That person already has a RetryHawk account.");
        await db.user.create({ data: { merchantId: m.id, email, name: String(u.name || email.split("@")[0]).slice(0, 80), role: role === "admin" ? "admin" : "viewer" } });
        teamChanged = true;
      }
    }
    if (teamChanged) changed.push("team");
  }
  data.settings = json(next);
  await db.merchant.update({ where: { id: m.id }, data });
  if (changed.length) await audit(m.id, "settings.updated", "settings", m.id, changed.join(", "));
  return liveSettings();
}

/* ----------------------------------- Audit ---------------------------------- */

export async function liveAudit(): Promise<AuditLog[]> {
  const m = await merchant();
  const rows = await prisma().auditLog.findMany({ where: { merchantId: m.id }, orderBy: { at: "desc" }, take: 300 });
  return rows.map((r) => ({ id: r.id, at: r.at.toISOString(), actor: r.actor, action: r.action, entity: r.entity, entityId: r.entityId, meta: r.meta ?? undefined }));
}
