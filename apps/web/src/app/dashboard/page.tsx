"use client";

import { ArrowRight, CalendarClock, Download, Play, ShieldAlert, Timer, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { StripeBusiness } from "@/components/app/stripe-business";
import { EVENT_ICON, STEP_ICON, STEP_COLOR, eventTone } from "@/components/app/timeline";
import { Donut, RecoveryArea, Ring } from "@/components/charts";
import { Button, Card, CardHeader, CategoryBadge, Delta, Segmented, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import { CATEGORY_META, classifyDecline } from "@retryhawk/core";
import { ago, delta, money, pct, usd } from "@/lib/format";
import type { Channel, OverviewData } from "@/lib/types";

const CHANNEL: Record<Channel, { label: string; color: string }> = {
  retry: { label: "Smart retries", color: "#1d5b3a" },
  email: { label: "Email", color: "#a9dc3f" },
  card_update: { label: "Card update", color: "#5560d8" },
  sms: { label: "SMS", color: "#2f8fc7" },
  whatsapp: { label: "WhatsApp", color: "#25d366" },
  in_app: { label: "In-app", color: "#d9931f" },
  organic: { label: "Organic", color: "#c9c6b9" },
};

export default function OverviewPage() {
  const [range, setRange] = useState<"7d" | "30d" | "90d">("30d");
  const { data, reload } = useApi<OverviewData>(`/api/overview?range=${range}`);
  const { data: session } = useApi<{ user: { name: string } | null }>("/api/auth/session");
  const firstName = session?.user?.name?.split(" ")[0];
  const toast = useToast();
  const [running, setRunning] = useState<string | null>(null);
  const k = data?.kpis;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  async function runNow(paymentId: string, jobId: string) {
    setRunning(jobId);
    try {
      const r = await api<{ message: string }>(`/api/payments/${paymentId}`, { json: { action: "run_next" } });
      toast({ kind: "success", title: r.message });
      notifyChange();
      reload();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setRunning(null);
    }
  }

  const totalChannel = data?.byChannel.reduce((a, c) => a + c.amount, 0) ?? 0;

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        eyebrow={`${greet}${firstName ? `, ${firstName}` : ""} · ${new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}`}
        title={
          <>
            Revenue <span className="accent">recovered</span>
          </>
        }
        actions={
          <>
            <Segmented value={range} onChange={setRange} options={[{ value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "90d", label: "90 days" }]} />
            <a href="/api/reports/export">
              <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />}>
                Export
              </Button>
            </a>
          </>
        }
      />

      <StripeBusiness />

      {/* Hero */}
      <div className="grid gap-4 xl:grid-cols-[1.75fr_1fr]">
        <div className="dots-dark relative overflow-hidden rounded-2xl bg-night p-6 text-white shadow-pop">
          <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-revive/10 blur-3xl" />
          <div className="relative flex flex-wrap items-start justify-between gap-6">
            <div>
              <div className="text-xs font-medium text-white/55">Recovered revenue · last {range.replace("d", " days")}</div>
              <div className="mt-2 flex items-end gap-3">
                {k ? <span className="font-display text-[64px] leading-[0.9] tracking-tight num">{usd(k.recovered / 100)}</span> : <Skeleton className="h-14 w-60 opacity-10" />}
                {k && <Delta value={delta(k.recovered, k.recoveredPrev)} className="mb-2 bg-revive/15 text-revive" />}
              </div>
              <div className="mt-2 text-[13px] text-white/50">
                {k ? (
                  <>
                    That&apos;s <span className="font-medium text-revive">{Math.round(k.roi)}×</span> what you pay for RetryHawk. vs {usd(k.recoveredPrev / 100)} the period before.
                  </>
                ) : (
                  " "
                )}
              </div>
            </div>
            <div className="flex gap-5 text-xs">
              <Legend color="#c6f16b" label="Recovered" />
              <Legend color="#e2553f" label="Failed" dashed />
            </div>
          </div>
          <div className="relative mt-4 -mx-2">
            {data ? <RecoveryArea data={data.series} height={230} /> : <div className="h-[230px]" />}
            {data && data.series.every((p) => !p.failed && !p.recovered) && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <NA dark text="No failed or recovered payments in this period" />
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Card className="col-span-2 flex items-center gap-5 p-5">
            <div className="relative grid place-items-center">
              <Ring value={k?.recoveryRate ?? 0} size={86} stroke={9} />
              <span className="absolute font-display text-[22px] num">{k ? Math.round(k.recoveryRate * 100) : "0"}%</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-muted">
                Recovery rate {k && <Delta value={k.recoveryRate - k.recoveryRatePrev} />}
              </div>
              <p className="mt-1.5 text-[13px] leading-snug text-ink-2">
                Of every failed dollar that finished its sequence, <b className="num">{k ? pct(k.recoveryRate, 0) : "0"}</b> came back. Industry median is ~38%.
              </p>
            </div>
          </Card>
          <Kpi icon={<ShieldAlert />} label="At-risk revenue" value={k ? usd(k.atRisk / 100) : null} sub={k ? `${k.activeCount} payments in recovery` : ""} tone="ember" href="/dashboard/payments?status=active" />
          <Kpi icon={<Timer />} label="Avg. time to recover" value={k ? `${k.avgDaysToRecover.toFixed(1)} days` : null} sub="from first failure" tone="iris" />
          <Kpi icon={<CalendarClock />} label="Pre-dunning saves" value={k ? String(k.preDunningSaves) : null} sub="cards updated before failing" tone="sky" href="/dashboard/pre-dunning" />
          <Kpi icon={<TrendingUp />} label="MRR saved (annualised)" value={k ? usd((k.recovered / 100) * (30 / Number(range.replace("d", ""))) * 12, true) : null} sub="if recovered subs stay" tone="forest" />
        </div>
      </div>

      {/* Breakdown row */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Recovery by decline type" subtitle="Failed vs recovered in period" />
          <div className="space-y-3.5 px-5 pb-5">
            {data && !data.byCategory.some((c) => c.failed > 0) && <NA text="No failed payments in this period" />}
            {data
              ? data.byCategory.filter((c) => c.failed > 0).map((c) => (
                  <div key={c.category}>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2">
                        <CategoryBadge category={c.category} />
                        <span className="text-muted">{CATEGORY_META[c.category].label}</span>
                      </span>
                      <span className="num text-ink-2">
                        {usd(c.recovered)} <span className="text-faint">/ {usd(c.failed)}</span>
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-paper-2">
                      <div className={cn("h-full rounded-full", CATEGORY_META[c.category].dot)} style={{ width: `${(c.recovered / Math.max(c.failed, 1)) * 100}%` }} />
                    </div>
                  </div>
                ))
              : Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8" />)}
          </div>
        </Card>

        <Card>
          <CardHeader title="What recovered it" subtitle="Attribution by channel" />
          {data && totalChannel === 0 ? (
            <div className="px-5 pb-5">
              <NA text="Nothing recovered in this period yet" />
            </div>
          ) : (
          <div className="flex items-center gap-4 px-5 pb-5">
            <div className="relative w-[150px] shrink-0">
              {data && <Donut data={data.byChannel.filter((c) => c.amount > 0).map((c) => ({ name: CHANNEL[c.channel].label, value: c.amount, color: CHANNEL[c.channel].color }))} height={150} />}
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                <div>
                  <div className="font-display text-xl num">{usd(totalChannel, true)}</div>
                  <div className="text-[10px] text-faint">total</div>
                </div>
              </div>
            </div>
            <ul className="flex-1 space-y-2">
              {data?.byChannel.map((c) => (
                <li key={c.channel} className="flex items-center gap-2 text-xs">
                  <span className="size-2.5 rounded-[3px]" style={{ background: CHANNEL[c.channel].color }} />
                  <span className="flex-1 text-ink-2">{CHANNEL[c.channel].label}</span>
                  <span className="num text-muted">{totalChannel ? pct(c.amount / totalChannel, 0) : "0%"}</span>
                </li>
              ))}
            </ul>
          </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Top decline codes" subtitle="Volume and recovery rate" action={<Link href="/dashboard/reports" className="text-xs text-muted hover:text-ink">Reports →</Link>} />
          {data && data.topCodes.length === 0 && (
            <div className="px-5 pb-5">
              <NA text="No declines in this period" />
            </div>
          )}
          <table className="w-full text-xs">
            <tbody>
              {data?.topCodes.map((c) => (
                <tr key={c.code} className="border-t border-line">
                  <td className="py-2 pl-5">
                    <div className="font-mono text-[11px] text-ink-2">{c.code}</div>
                    <div className="text-[10px] text-faint">{classifyDecline(c.code).label}</div>
                  </td>
                  <td className="num py-2 text-right text-muted">{c.count}</td>
                  <td className="py-2 pr-5 pl-3">
                    <div className="flex items-center justify-end gap-2">
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-paper-2">
                        <div className="h-full rounded-full bg-forest-2" style={{ width: `${c.rate * 100}%` }} />
                      </div>
                      <span className="num w-9 text-right font-medium">{pct(c.rate, 0)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      {/* Activity row */}
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                Live activity <span className="size-1.5 animate-pulse-dot rounded-full bg-revive-2" />
              </span>
            }
            subtitle="Every retry, message and recovery as it happens"
            action={<Link href="/dashboard/payments" className="text-xs text-muted hover:text-ink">All payments →</Link>}
          />
          <ul className="divide-y divide-line">
            {data?.activity.map((e) => (
              <li key={e.id}>
                <Link href={`/dashboard/payments/${e.paymentId}`} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-paper/60">
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full ring-2 [&_svg]:size-3.5", eventTone(e))}>{EVENT_ICON[e.type]}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px]">
                      <span className="font-medium">{e.customer}</span> <span className="text-muted">· {e.title}</span>
                    </div>
                  </div>
                  <span className={cn("num text-xs", e.type === "recovered" ? "font-semibold text-forest" : "text-muted")}>
                    {e.type === "recovered" ? "+" : ""}
                    {money(e.amount, e.currency)}
                  </span>
                  <span className="w-16 text-right text-[11px] text-faint">{ago(e.at)}</span>
                </Link>
              </li>
            ))}
            {!data && Array.from({ length: 6 }).map((_, i) => <li key={i} className="px-5 py-2.5"><Skeleton className="h-6" /></li>)}
            {data && data.activity.length === 0 && (
              <li className="px-5 pb-5">
                <NA text="No activity yet. Events show up here as soon as Stripe reports them." />
              </li>
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Up next" subtitle="Scheduled by the recovery engine" action={<Link href="/dashboard/simulator" className="text-xs text-muted hover:text-ink">Simulator →</Link>} />
          <ul className="space-y-1 px-3 pb-3">
            {data?.upcoming.map((j) => (
              <li key={j.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-paper/70">
                <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-3.5", STEP_COLOR[j.type])}>{STEP_ICON[j.type]}</span>
                <Link href={`/dashboard/payments/${j.paymentId}`} className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{j.label}</div>
                  <div className="truncate text-[11px] text-muted">
                    {j.customer} · {money(j.amount, j.currency)} · {ago(j.runAt)}
                  </div>
                </Link>
                <Button size="xs" variant="secondary" className="opacity-0 group-hover:opacity-100" loading={running === j.id} icon={<Play className="size-3" />} onClick={() => runNow(j.paymentId, j.id)}>
                  Run now
                </Button>
              </li>
            ))}
            {data && data.upcoming.length === 0 && (
              <li className="px-2 pb-2">
                <NA text="Nothing scheduled. You're all caught up." />
              </li>
            )}
          </ul>
          <div className="mx-3 mb-3 flex items-center justify-between rounded-xl bg-mint px-4 py-3">
            <div className="text-xs text-forest">
              <div className="font-semibold">Payday-aware retries are on</div>
              <div className="opacity-75">Insufficient-funds retries are timed for each customer&apos;s payday.</div>
            </div>
            <Link href="/dashboard/settings">
              <ArrowRight className="size-4 text-forest" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-white/60">
      <span className="h-0.5 w-4 rounded" style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)` : color }} />
      {label}
    </span>
  );
}

function Kpi({ icon, label, value, sub, tone, href }: { icon: React.ReactNode; label: string; value: string | null; sub: string; tone: "ember" | "iris" | "sky" | "forest"; href?: string }) {
  const tones = { ember: "bg-ember-soft text-ember", iris: "bg-iris-soft text-iris", sky: "bg-sky-soft text-sky", forest: "bg-mint text-forest" };
  const inner = (
    <Card className={cn("h-full p-4 transition", href && "hover:border-line-2 hover:shadow-pop")}>
      <div className="flex items-center gap-2">
        <span className={cn("grid size-7 place-items-center rounded-lg [&_svg]:size-3.5", tones[tone])}>{icon}</span>
        <span className="text-xs font-medium text-muted">{label}</span>
      </div>
      <div className="mt-3 font-display text-[28px] leading-none num">{value ?? <Skeleton className="h-7 w-24" />}</div>
      <div className="mt-1.5 text-[11px] text-faint">{sub}</div>
    </Card>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

/** Shown instead of a blank card when there's nothing to show yet. */
function NA({ text, dark }: { text: string; dark?: boolean }) {
  return (
    <div className={cn("grid min-h-[150px] place-items-center rounded-xl border border-dashed px-4 py-6 text-center", dark ? "border-white/15 bg-night/60 backdrop-blur-[1px]" : "border-line-2 bg-paper-2/40")}>
      <div>
        <div className={cn("font-display text-[26px] leading-none tracking-tight", dark ? "text-white/45" : "text-faint")}>N/A</div>
        <div className={cn("mt-1.5 max-w-[240px] text-[12px]", dark ? "text-white/55" : "text-muted")}>{text}</div>
      </div>
    </div>
  );
}
