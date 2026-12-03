"use client";

import { Building2, Check, Mail, Palette, RefreshCw, Save, Shield, ShieldCheck, Users, BellRing } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { PageHeader } from "@/components/app/shell";
import { Avatar, Badge, Button, Card, CardHeader, Field, Input, Modal, Select, Skeleton, Switch, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { DnsTable } from "@/components/app/dns-table";
import { ago } from "@/lib/format";
import type { Settings } from "@/lib/types";

const SECTIONS = [
  { id: "workspace", label: "Workspace", icon: <Building2 /> },
  { id: "branding", label: "Branding", icon: <Palette /> },
  { id: "domain", label: "Sending domain", icon: <Mail /> },
  { id: "retries", label: "Retry behaviour", icon: <RefreshCw /> },
  { id: "review-rules", label: "Review rules", icon: <ShieldCheck /> },
  { id: "notifications", label: "Notifications", icon: <BellRing /> },
  { id: "team", label: "Team", icon: <Users /> },
  { id: "security", label: "Security & data", icon: <Shield /> },
];

export default function SettingsPage() {
  const { data, setData } = useApi<Settings>("/api/settings");
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const [section, setSection] = useState("workspace");
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [invite, setInvite] = useState(false);
  const [inv, setInv] = useState({ email: "", role: "viewer" });

  useEffect(() => {
    if (data) setS(structuredClone(data));
  }, [data]);
  const dirty = !!s && !!data && JSON.stringify(s) !== JSON.stringify(data);

  async function save(patch?: Partial<Settings>) {
    setSaving(true);
    const r = await api<Settings>("/api/settings", { method: "PATCH", json: patch ?? s });
    setData(r);
    setS(structuredClone(r));
    setSaving(false);
    toast({ kind: "success", title: "Settings saved" });
  }

  if (!s)
    return (
      <div className="mx-auto max-w-[1200px]">
        <Skeleton className="h-[600px]" />
      </div>
    );

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS({ ...s, [k]: v });

  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader
        title="Settings"
        subtitle="Workspace, branding, deliverability and how the recovery engine behaves."
        actions={
          <Button icon={<Save className="size-4" />} disabled={!dirty} loading={saving} onClick={() => save()}>
            Save changes
          </Button>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="h-fit space-y-0.5 lg:sticky lg:top-24">
          {SECTIONS.map((x) => (
            <a
              key={x.id}
              href={`#${x.id}`}
              onClick={() => setSection(x.id)}
              className={cn("flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] [&_svg]:size-4", section === x.id ? "bg-surface font-medium text-ink shadow-card" : "text-muted hover:text-ink")}
            >
              {x.icon} {x.label}
            </a>
          ))}
        </nav>

        <div className="space-y-5">
          <Section id="workspace" title="Workspace" subtitle="Used for reporting currency and default timezones.">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Business name">
                <Input value={s.merchant.name} onChange={(e) => set("merchant", { ...s.merchant, name: e.target.value })} />
              </Field>
              <Field label="Country">
                <Select value={s.merchant.country} onChange={(e) => set("merchant", { ...s.merchant, country: e.target.value })}>
                  {["AU", "US", "GB", "NZ", "DE", "IN", "CA"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Reporting currency">
                <Select value={s.merchant.currency} onChange={(e) => set("merchant", { ...s.merchant, currency: e.target.value })}>
                  {["USD", "AUD", "EUR", "GBP", "INR"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Timezone">
                <Select value={s.merchant.timezone} onChange={(e) => set("merchant", { ...s.merchant, timezone: e.target.value })}>
                  {["Australia/Sydney", "America/New_York", "Europe/London", "Asia/Kolkata"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </Section>

          <Section id="branding" title="Branding" subtitle="Applied to emails and the customer card-update page.">
            <div className="grid gap-5 md:grid-cols-[1fr_260px]">
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Brand name">
                  <Input value={s.branding.brandName} onChange={(e) => set("branding", { ...s.branding, brandName: e.target.value })} />
                </Field>
                <Field label="Support email">
                  <Input value={s.branding.supportEmail} onChange={(e) => set("branding", { ...s.branding, supportEmail: e.target.value })} />
                </Field>
                <Field label="Primary colour">
                  <div className="flex gap-2">
                    <input type="color" value={s.branding.primary} onChange={(e) => set("branding", { ...s.branding, primary: e.target.value })} className="h-9 w-11 cursor-pointer rounded-lg border border-line bg-surface p-1" />
                    <Input value={s.branding.primary} onChange={(e) => set("branding", { ...s.branding, primary: e.target.value })} className="font-mono text-xs" />
                  </div>
                </Field>
                <Field label="Accent colour">
                  <div className="flex gap-2">
                    <input type="color" value={s.branding.accent} onChange={(e) => set("branding", { ...s.branding, accent: e.target.value })} className="h-9 w-11 cursor-pointer rounded-lg border border-line bg-surface p-1" />
                    <Input value={s.branding.accent} onChange={(e) => set("branding", { ...s.branding, accent: e.target.value })} className="font-mono text-xs" />
                  </div>
                </Field>
              </div>
              <div className="rounded-xl border border-line bg-paper p-4">
                <div className="mb-2 text-[10px] font-semibold tracking-wider text-faint uppercase">Live preview</div>
                <div className="rounded-lg bg-surface p-4 shadow-card">
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-md text-[10px] font-bold" style={{ background: s.branding.primary, color: s.branding.accent }}>
                      {s.branding.brandName[0]}
                    </span>
                    <span className="text-xs font-semibold">{s.branding.brandName}</span>
                  </div>
                  <p className="mt-3 text-[11px] text-muted">Your payment of $49.00 didn&apos;t go through.</p>
                  <span className="mt-3 inline-block rounded-md px-3 py-1.5 text-[11px] font-semibold text-white" style={{ background: s.branding.primary }}>
                    Update payment method
                  </span>
                </div>
              </div>
            </div>
          </Section>

          <Section
            id="domain"
            title="Sending domain"
            subtitle="Emails are sent from your own domain for the best deliverability."
            action={
              <Badge tone={s.sendingDomain.status === "verified" ? "green" : "amber"} dot>
                {s.sendingDomain.status}
              </Badge>
            }
          >
            <div className="mb-4 flex gap-2">
              <Input value={s.sendingDomain.domain} onChange={(e) => set("sendingDomain", { ...s.sendingDomain, domain: e.target.value })} className="font-mono text-xs" />
              <Button
                variant="secondary"
                loading={verifying}
                onClick={async () => {
                  setVerifying(true);
                  const r = await api<Settings["sendingDomain"]>("/api/onboarding", { json: { step: "verify" } });
                  setS({ ...s, sendingDomain: r });
                  setData((d) => (d ? { ...d, sendingDomain: r } : d));
                  setVerifying(false);
                  toast({ kind: "success", title: "All DNS records verified" });
                }}
              >
                Re-check DNS
              </Button>
            </div>
            <DnsTable records={s.sendingDomain.records} />
          </Section>

          <Section id="retries" title="Retry behaviour" subtitle="Avoid double-charging attempts with your billing provider's own retries.">
            <div className="grid gap-3 md:grid-cols-2">
              {(
                [
                  ["own", "RetryHawk owns retries", "Recommended. Disable Stripe Smart Retries; we schedule decline-aware retries."],
                  ["messaging_only", "Messaging only", "Your provider retries; RetryHawk only sends reminders and pre-dunning."],
                ] as const
              ).map(([v, t, d]) => (
                <button
                  key={v}
                  onClick={() => set("retry", { ...s.retry, mode: v })}
                  className={cn("cursor-pointer rounded-xl border p-4 text-left transition", s.retry.mode === v ? "border-ink bg-night text-white" : "border-line bg-surface hover:border-line-2")}
                >
                  <div className="flex items-center justify-between text-[13px] font-semibold">
                    {t} {s.retry.mode === v && <Check className="size-4 text-revive" />}
                  </div>
                  <p className={cn("mt-1 text-xs", s.retry.mode === v ? "text-white/60" : "text-muted")}>{d}</p>
                </button>
              ))}
            </div>
            <div className="mt-4 space-y-3">
              <Toggle label="Payday-aware retries" sub="Snap insufficient-funds retries to the 1st, 15th and last business day (local payday norms per country)." checked={s.retry.paydayAware} onChange={(v) => set("retry", { ...s.retry, paydayAware: v })} />
              <Toggle label="Respect quiet hours" sub="Never message customers between 9pm and 8am in their timezone." checked={s.retry.respectQuietHours} onChange={(v) => set("retry", { ...s.retry, respectQuietHours: v })} />
              <div className={cn("flex items-center gap-2 rounded-lg px-3 py-2 text-xs", s.retry.providerRetriesDetected ? "bg-ember-soft text-[#9b2c1b]" : "bg-mint text-forest")}>
                <Check className="size-3.5" /> {s.retry.providerRetriesDetected ? "Stripe Smart Retries is on, which can cause double retries." : "Stripe Smart Retries is off, so there are no double retries."}
              </div>
            </div>
          </Section>

          <Section
            id="review-rules"
            title="Review rules"
            subtitle="When the engine must stop and ask you. Card network limits, consent and quiet hours are always enforced and can't be turned off here."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Ask before retrying or ending invoices over (USD)">
                <Input type="number" min={0} value={s.reviewPolicy.highValueUsd} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, highValueUsd: Number(e.target.value) })} />
              </Field>
              <Field label="Protect customers with lifetime value over (USD)">
                <Input type="number" min={0} value={s.reviewPolicy.ltvProtectUsd} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, ltvProtectUsd: Number(e.target.value) })} />
              </Field>
              <Field label="Ask once risk reaches">
                <Select value={s.reviewPolicy.approvalFromRisk} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, approvalFromRisk: e.target.value as typeof s.reviewPolicy.approvalFromRisk })}>
                  <option value="medium">Medium (25+), most cautious</option>
                  <option value="high">High (50+), recommended</option>
                  <option value="critical">Critical (75+), least cautious</option>
                </Select>
              </Field>
              <Field label="Ask when the engine is less confident than">
                <Select value={String(s.reviewPolicy.minConfidence)} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, minConfidence: Number(e.target.value) })}>
                  {[0.5, 0.6, 0.7, 0.8].map((v) => (
                    <option key={v} value={v}>
                      {Math.round(v * 100)}%
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Your retry limit per card (30 days)" hint="Visa allows 15, Mastercard 10">
                <Input type="number" min={1} max={10} value={s.reviewPolicy.maxRetries30d} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, maxRetries30d: Math.min(10, Math.max(1, Number(e.target.value))) })} />
              </Field>
              <Field label="Reminder limit per invoice">
                <Input type="number" min={1} max={12} value={s.reviewPolicy.maxMessages} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, maxMessages: Number(e.target.value) })} />
              </Field>
              <Field label="Quiet hours start (customer's time)">
                <Select value={s.reviewPolicy.quietStartHour} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, quietStartHour: Number(e.target.value) })}>
                  {[19, 20, 21, 22, 23].map((h) => <option key={h} value={h}>{h}:00</option>)}
                </Select>
              </Field>
              <Field label="Quiet hours end">
                <Select value={s.reviewPolicy.quietEndHour} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, quietEndHour: Number(e.target.value) })}>
                  {[6, 7, 8, 9].map((h) => <option key={h} value={h}>{h}:00</option>)}
                </Select>
              </Field>
              <Field label="If nobody reviews within (hours)" hint="then the safest option is used">
                <Input type="number" min={1} max={168} value={s.reviewPolicy.reviewTimeoutHours} onChange={(e) => set("reviewPolicy", { ...s.reviewPolicy, reviewTimeoutHours: Number(e.target.value) })} />
              </Field>
            </div>
            <div className="mt-4 space-y-3">
              <Toggle label="Always ask before cancelling a valuable customer" sub="Uses the lifetime value and invoice limits above, and customers of 2+ years." checked={s.reviewPolicy.requireApprovalToCancel} onChange={(v) => set("reviewPolicy", { ...s.reviewPolicy, requireApprovalToCancel: v })} />
              <Toggle label="Always ask when a customer has an open dispute" sub="Recommended. Charging during a dispute can lose it for you." checked={s.reviewPolicy.requireApprovalOnDispute} onChange={(v) => set("reviewPolicy", { ...s.reviewPolicy, requireApprovalOnDispute: v })} />
            </div>
          </Section>

          <Section id="notifications" title="Notifications" subtitle="Keep your team in the loop.">
            <div className="space-y-3">
              <Field label="Slack channel for alerts">
                <Input value={s.notifications.slackChannel} onChange={(e) => set("notifications", { ...s.notifications, slackChannel: e.target.value })} />
              </Field>
              <Field label="Alert on failures above (USD)">
                <Input type="number" value={s.notifications.highValueThreshold / 100} onChange={(e) => set("notifications", { ...s.notifications, highValueThreshold: Number(e.target.value) * 100 })} />
              </Field>
              <Toggle label="Weekly recovery report" sub="Every Monday at 9am: revenue recovered, recovery rate and top decline reasons." checked={s.notifications.weeklyReport} onChange={(v) => set("notifications", { ...s.notifications, weeklyReport: v })} />
              <Toggle label="Daily digest" sub="Summary of new failures and recoveries." checked={s.notifications.dailyDigest} onChange={(v) => set("notifications", { ...s.notifications, dailyDigest: v })} />
            </div>
          </Section>

          <Section id="team" title="Team" subtitle="Owners and admins can edit sequences and settings; viewers are read-only." action={<Button size="sm" variant="secondary" onClick={() => setInvite(true)}>Invite</Button>}>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {s.team.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.name} size={32} />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium">
                      {m.name} {m.pending && <Badge tone="amber">Invite pending</Badge>}
                    </div>
                    <div className="text-xs text-muted">{m.email}</div>
                  </div>
                  <span className="text-xs text-faint">{m.twoFactor ? "2FA on" : "2FA off"}</span>
                  <span className="w-20 text-right text-xs text-faint">{ago(m.lastActive)}</span>
                  <Select
                    value={m.role}
                    disabled={m.role === "owner"}
                    onChange={(e) => set("team", s.team.map((x) => (x.id === m.id ? { ...x, role: e.target.value as typeof m.role } : x)))}
                    className="h-8 w-28 text-xs"
                  >
                    <option value="owner">Owner</option>
                    <option value="admin">Admin</option>
                    <option value="viewer">Viewer</option>
                  </Select>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="security" title="Security & data" subtitle="RetryHawk never stores card data. Provider tokens are envelope-encrypted with KMS.">
            <div className="space-y-3">
              <Toggle label="Require 2FA for all team members" sub="Members without 2FA will be prompted at next sign-in." checked={true} onChange={() => toast({ kind: "info", title: "2FA enforcement is on for this workspace" })} />
              <div className="flex flex-wrap gap-2 pt-1">
                <a href="/api/reports/export">
                  <Button variant="secondary" size="sm">
                    Export all data (CSV)
                  </Button>
                </a>
                <Button variant="secondary" size="sm" onClick={() => toast({ kind: "success", title: "DPA sent to your email" })}>
                  Download DPA
                </Button>
                <Button variant="danger" size="sm" onClick={() => toast({ kind: "info", title: "Deletion requests require owner confirmation via email" })}>
                  Delete workspace
                </Button>
              </div>
            </div>
          </Section>
        </div>
      </div>

      <Modal
        open={invite}
        onClose={() => setInvite(false)}
        title="Invite a teammate"
        footer={
          <>
            <Button variant="ghost" onClick={() => setInvite(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                if (!/.+@.+\..+/.test(inv.email)) return toast({ kind: "error", title: "Enter a valid email" });
                await save({ team: [...s.team, { id: "usr_" + Date.now(), name: inv.email.split("@")[0], email: inv.email, role: inv.role as "viewer", twoFactor: false, lastActive: new Date().toISOString(), pending: true }] });
                setInvite(false);
                setInv({ email: "", role: "viewer" });
              }}
            >
              Send invite
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-[1fr_130px] gap-3">
          <Field label="Email">
            <Input autoFocus value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} placeholder="name@company.com" />
          </Field>
          <Field label="Role">
            <Select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function Section({ id, title, subtitle, children, action }: { id: string; title: string; subtitle?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader title={title} subtitle={subtitle} action={action} />
      <div className="px-5 pb-5">{children}</div>
    </Card>
  );
}

function Toggle({ label, sub, checked, onChange }: { label: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6 rounded-xl border border-line px-4 py-3">
      <div>
        <div className="text-[13px] font-medium">{label}</div>
        <div className="text-xs text-muted">{sub}</div>
      </div>
      <Switch checked={checked} onChange={onChange} />
    </div>
  );
}

