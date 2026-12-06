"use client";

import { CalendarClock, CheckCircle2, CircleDashed, FlaskConical, Hourglass, Loader2, ShieldCheck, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { RecoveryModeControl, type RecoveryMode } from "@/components/app/recovery-mode";
import { PageHeader } from "@/components/app/shell";
import { EVENT_ICON, STEP_COLOR, STEP_ICON, eventTone } from "@/components/app/timeline";
import { Card, Skeleton, cn } from "@/components/ui";
import { useApi } from "@/lib/client";
import { ago, money } from "@/lib/format";
import type { StepType, TimelineType } from "@/lib/types";

type Activity = {
  mode: RecoveryMode;
  engine: { working: boolean; nextCheckAt: string; lastActionAt: string | null; everyMinutes: number };
  counts: { inRecovery: number; scheduled: number; dueNow: number; waiting: number; doneToday: number };
  allowance: { perHour: number; used: number; remaining: number; nextFreeAt: string | null };
  running: { paymentId: string; customer: string; amount: number; currency: string }[];
  upNext: { id: string; paymentId: string; customer: string; email: string | null; amount: number; currency: string; type: StepType; label: string; runAt: string; smart: boolean; due: boolean; deferrals: number; queue: number | null; fitsThisHour: boolean | null }[];
  waiting: { id: string; paymentId: string; customer: string; amount: number; currency: string; summary: string; risk: number; expiresAt: string }[];
  recent: { id: string; paymentId: string; customer: string; at: string; type: string; title: string; detail: string | null; result: string | null; actor: string | null }[];
};

const REFRESH_MS = 10_000;

/** "in 3 hours", "tomorrow 9:00 am", "Dec 12, 9:00 am" */
function when(iso: string, now: number) {
  const t = new Date(iso).getTime();
  const mins = Math.round((t - now) / 60_000);
  if (mins <= 0) return "due now";
  if (mins < 60) return `in ${mins} min`;
  if (mins < 6 * 60) return `in ${Math.round(mins / 60)} h`;
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const today = new Date(now);
  const tomorrow = new Date(now + 86_400_000);
  if (d.toDateString() === today.toDateString()) return `today ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

export default function ActivityPage() {
  const { data, reload } = useApi<Activity>("/api/activity");
  const [now, setNow] = useState(() => Date.now());

  // Live: refetch every 10 seconds while the tab is visible.
  useEffect(() => {
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (document.visibilityState === "visible") reload();
    }, REFRESH_MS);
    return () => window.clearInterval(t);
  }, [reload]);

  const practice = data?.mode.practice;
  const groups = data
    ? [
        { title: practice ? "Would run now (in priority order)" : "Due now, in priority order", items: data.upNext.filter((j) => j.due).sort((a, b) => (a.queue ?? 999) - (b.queue ?? 999)) },
        { title: "Next 24 hours", items: data.upNext.filter((j) => !j.due && new Date(j.runAt).getTime() - now < 86_400_000) },
        { title: "Later", items: data.upNext.filter((j) => new Date(j.runAt).getTime() - now >= 86_400_000) },
      ].filter((g) => g.items.length)
    : [];

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-revive-2" /> Updates every {REFRESH_MS / 1000} seconds
          </span>
        }
        title="Live activity"
        subtitle="What RetryHawk is doing right now: every retry and reminder it's about to run, for which customer and when, what's waiting for you, and what just happened."
        actions={<RecoveryModeControl />}
      />

      {!data ? (
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      ) : (
        <>
          <EngineStatus a={data} now={now} />

          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Count label="In recovery" value={data.counts.inRecovery} hint="failed payments" />
            <Count label="Steps planned" value={data.counts.scheduled} hint="retries and reminders" />
            <Count label={practice ? "Would run now" : "Due now"} value={data.counts.dueNow} hint={practice ? "paused in practice mode" : "on the next check"} tone={data.counts.dueNow ? "amber" : undefined} />
            <Count label="Waiting for you" value={data.counts.waiting} hint="owner reviews" tone={data.counts.waiting ? "amber" : undefined} href="/dashboard/reviews" />
            <Count label="This hour" value={data.allowance.used} hint={`of ${data.allowance.perHour} steps used${data.allowance.nextFreeAt ? ` · next slot ${when(data.allowance.nextFreeAt, now)}` : ""}`} tone={data.allowance.remaining === 0 ? "amber" : undefined} />
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-4">
              {data.running.length > 0 && (
                <Card className="p-5">
                  <SectionTitle icon={<Loader2 className="size-4 animate-spin text-forest" />} title="Working on now" />
                  <ul className="mt-3 space-y-2">
                    {data.running.map((r) => (
                      <li key={r.paymentId}>
                        <Link href={`/dashboard/payments/${r.paymentId}`} className="flex items-center gap-3 rounded-xl border border-forest/20 bg-mint/50 px-3 py-2.5 text-[13px] hover:border-forest/40">
                          <span className="flex-1 font-medium">{r.customer}</span>
                          <span className="num text-muted">{money(r.amount, r.currency, { cents: true })}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card className="p-5">
                <SectionTitle
                  icon={<CalendarClock className="size-4 text-ink-2" />}
                  title={practice ? "What it will do (paused until you start recovery)" : "Up next"}
                  sub={`${data.counts.scheduled} planned step${data.counts.scheduled === 1 ? "" : "s"}${data.upNext.length < data.counts.scheduled ? `, showing the next ${data.upNext.length}` : ""}. Up to ${data.allowance.perHour} run each hour, highest expected recovery first; the rest wait their turn.`}
                />
                {groups.length === 0 ? (
                  <Empty text={data.mode.connected ? "Nothing planned. New failed payments show up here as soon as Stripe reports them." : "Connect Stripe to see the recovery plan."} />
                ) : (
                  groups.map((g) => (
                    <div key={g.title} className="mt-4">
                      <div className="mb-1.5 text-[11px] font-bold tracking-[0.14em] text-faint uppercase">{g.title}</div>
                      <ul className="divide-y divide-line rounded-xl border border-line">
                        {g.items.map((j) => (
                          <li key={j.id}>
                            <Link href={`/dashboard/payments/${j.paymentId}`} className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-paper-2/60">
                              {j.queue !== null && (
                                <span title="Place in the queue: highest expected recovery first" className="num w-7 shrink-0 text-center text-[12px] font-semibold text-faint">#{j.queue}</span>
                              )}
                              <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4", STEP_COLOR[j.type] ?? "bg-paper-2 text-ink-2", practice && "opacity-60")}>{STEP_ICON[j.type]}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-medium text-ink">
                                  {j.label}
                                  {j.smart && <span className="ml-1.5 rounded bg-revive/25 px-1 text-[10px] font-semibold text-forest">smart time</span>}
                                </span>
                                <span className="block truncate text-[11px] text-muted">
                                  {j.customer}
                                  {j.email && j.email !== j.customer ? ` · ${j.email}` : ""} · <span className="num">{money(j.amount, j.currency, { cents: true })}</span>
                                  {j.deferrals > 0 && ` · moved ${j.deferrals}×`}
                                </span>
                              </span>
                              <span className={cn("shrink-0 text-right text-[12px] font-medium whitespace-nowrap", j.due ? (practice ? "text-[#8a5a0c]" : "text-forest") : "text-ink-2")}>{practice && j.due ? "paused" : j.due && j.fitsThisHour === false ? "waits for a free slot" : j.due ? "next check" : when(j.runAt, now)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </Card>
            </div>

            <div className="min-w-0 space-y-4">
              {data.waiting.length > 0 && (
                <Card className="p-5">
                  <SectionTitle icon={<ShieldCheck className="size-4 text-[#8a5a0c]" />} title="Waiting for your decision" sub="Risky steps hold until you approve or choose another option" />
                  <ul className="mt-3 space-y-2">
                    {data.waiting.map((r) => (
                      <li key={r.id}>
                        <Link href="/dashboard/reviews" className="block rounded-xl border border-amber/30 bg-amber-soft/60 px-3 py-2.5 hover:border-amber/60">
                          <div className="flex items-center gap-2 text-[13px]">
                            <span className="flex-1 truncate font-medium">{r.customer}</span>
                            <span className="num text-muted">{money(r.amount, r.currency, { cents: true })}</span>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-[#6b4708]">{r.summary}</div>
                          <div className="mt-1 text-[10px] text-faint">Risk {r.risk} · safe option taken {when(r.expiresAt, now).replace("due now", "now")} if no answer</div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card className="p-5">
                <SectionTitle icon={<Zap className="size-4 text-ink-2" />} title="Just happened" sub="Every webhook, decision, retry, message and recovery" />
                {data.recent.length === 0 ? (
                  <Empty text="No activity yet." />
                ) : (
                  <ol className="mt-3 space-y-0.5">
                    {data.recent.map((e) => (
                      <li key={e.id}>
                        <Link href={`/dashboard/payments/${e.paymentId}`} className="flex gap-3 rounded-lg px-2 py-2 hover:bg-paper-2/60">
                          <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full ring-2 [&_svg]:size-3.5", eventTone({ type: e.type as TimelineType, result: e.result as never }))}>
                            {EVENT_ICON[e.type as TimelineType] ?? <CircleDashed />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[12.5px] text-ink">
                              <b className="font-semibold">{e.customer}</b> · {e.title}
                            </span>
                            {e.detail && <span className="block truncate text-[11px] text-muted">{e.detail}</span>}
                          </span>
                          <span className="shrink-0 text-[11px] whitespace-nowrap text-faint">{ago(e.at, now)}</span>
                        </Link>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function EngineStatus({ a, now }: { a: Activity; now: number }) {
  const m = a.mode;
  const nextIn = Math.max(0, Math.round((new Date(a.engine.nextCheckAt).getTime() - now) / 60_000));
  const [icon, tone, title, body] = !m.connected
    ? [<CircleDashed key="i" />, "bg-paper-2 text-ink-2", "Not connected", "Connect Stripe and RetryHawk starts planning recovery for every failed payment."]
    : m.practice
      ? [<FlaskConical key="i" />, "bg-amber-soft text-[#8a5a0c]", "Practice mode: nothing runs yet", "Every step below is planned on your real data, but no card is charged and no customer is contacted until you start recovery."]
      : m.serverReason
        ? [<Hourglass key="i" />, "bg-amber-soft text-[#8a5a0c]", "Recovery is on, server is in dry run", m.serverReason]
        : [
            <CheckCircle2 key="i" />,
            "bg-mint text-forest",
            "Recovering",
            `The engine checks every ${a.engine.everyMinutes} minutes${nextIn ? ` (next in ${nextIn} min)` : " (checking now)"}.${a.engine.lastActionAt ? ` Last action ${ago(a.engine.lastActionAt, now)}.` : ""}${m.liveSince ? ` Live since ${new Date(m.liveSince).toLocaleDateString("en-US", { month: "short", day: "numeric" })}.` : ""}`,
          ];
  return (
    <Card className="flex items-start gap-4 p-5">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl [&_svg]:size-5", tone)}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[15px] font-semibold text-ink">{title}</div>
        <div className="mt-0.5 text-[13px] text-muted">{body}</div>
      </div>
    </Card>
  );
}

function Count({ label, value, hint, tone, href }: { label: string; value: number; hint: string; tone?: "amber"; href?: string }) {
  const inner = (
    <Card className={cn("h-full p-4", tone === "amber" && "border-amber/40", href && "transition hover:shadow-pop")}>
      <div className="text-[11px] font-medium text-muted">{label}</div>
      <div className={cn("font-display mt-1 text-[28px] leading-none num", tone === "amber" ? "text-[#8a5a0c]" : "text-ink")}>{value}</div>
      <div className="mt-1 text-[11px] text-faint">{hint}</div>
    </Card>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

function SectionTitle({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5">{icon}</span>
      <div>
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        {sub && <div className="text-[11px] text-muted">{sub}</div>}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="mt-3 rounded-xl border border-dashed border-line-2 px-4 py-8 text-center text-[12px] text-faint">{text}</div>;
}
