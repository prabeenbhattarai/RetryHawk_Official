"use client";

import { CheckCircle2, CircleDollarSign, Clock, CreditCard, LayoutGrid, Mail, RefreshCw, ShieldCheck, Webhook, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import { RecoveryArea } from "@/components/charts";
import { ActionPill, RiskMeter } from "@/components/app/decision-view";
import { cn } from "@/lib/cn";

// Product snapshots for the marketing site. Built from the same components
// as the dashboard (with sample data), so they always match the real app
// and follow light and dark mode.

export function BrowserFrame({ url, children, className }: { url: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-[22px] border border-line bg-surface shadow-[0_40px_80px_-30px_rgba(19,21,15,.45)]", className)}>
      <div className="flex items-center gap-2 border-b border-line bg-paper-2/70 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <div className="mx-auto flex h-6 max-w-[60%] flex-1 items-center justify-center rounded-md bg-surface px-3 font-mono text-[11px] text-faint">{url}</div>
      </div>
      <div className="bg-paper">{children}</div>
    </div>
  );
}

const SERIES = Array.from({ length: 15 }, (_, i) => {
  const wave = Math.sin(i * 0.8) * 0.5 + Math.cos(i * 0.33) * 0.5;
  return { date: new Date(Date.UTC(2026, 10, 3 + i * 2)).toISOString().slice(0, 10), failed: Math.round(2400 + wave * 800 + i * 50), recovered: Math.round(1400 + wave * 600 + i * 130) };
});

function MiniSidebar({ active }: { active: string }) {
  const items = [
    ["Overview", <LayoutGrid key="o" />],
    ["Failed payments", <CreditCard key="p" />],
    ["Review queue", <ShieldCheck key="r" />],
  ] as const;
  return (
    <div className="hidden w-[150px] shrink-0 flex-col gap-1 bg-night p-3 text-white sm:flex">
      <div className="mb-3 flex items-center gap-1.5 px-1 text-[12px] font-semibold">
        <span className="grid size-5 place-items-center rounded-md bg-revive text-[9px] font-bold text-night">R</span> RetryHawk
      </div>
      {items.map(([label, icon]) => (
        <div key={label} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-[10.5px] [&_svg]:size-3", label === active ? "bg-white/10 text-white" : "text-white/50")}>
          <span className={label === active ? "text-revive" : ""}>{icon}</span>
          {label}
          {label === "Review queue" && <span className="ml-auto rounded bg-amber px-1 text-[9px] font-bold text-night">3</span>}
        </div>
      ))}
      <div className="mt-auto rounded-lg bg-forest p-2">
        <div className="text-[9px] text-revive">Recovered · 30 days</div>
        <div className="text-[15px] font-bold">$48,920</div>
      </div>
    </div>
  );
}

/** Dashboard overview: KPIs, recovery chart and live activity. */
export function OverviewSnapshot() {
  const kpis = [
    ["Recovery rate", "64%", "text-forest"],
    ["At-risk revenue", "$12,480", "text-ink"],
    ["Avg. time to recover", "4.1 days", "text-ink"],
  ];
  const activity = [
    [<CircleDollarSign key="a" />, "Olivia Kim", "Smart retry succeeded", "+$249", "bg-revive text-night"],
    [<Mail key="b" />, "Lena Schmidt", "Card update email opened", "$39", "bg-sky-soft text-[#1d6591]"],
    [<XCircle key="c" />, "Arjun Patel", "Retry declined, next on the 15th", "$149", "bg-ember-soft text-ember"],
  ] as const;
  return (
    <BrowserFrame url="app.retryhawk.com/dashboard">
      <div className="flex min-h-[380px]">
        <MiniSidebar active="Overview" />
        <div className="min-w-0 flex-1 space-y-3 p-4">
          <div className="text-[15px] font-semibold">Revenue recovered</div>
          <div className="rounded-xl bg-night p-4 text-white">
            <div className="text-[10px] text-white/55">Recovered revenue · last 30 days</div>
            <div className="flex items-end gap-2">
              <span className="text-[28px] font-bold leading-none">$48,920</span>
              <span className="mb-1 rounded bg-revive/15 px-1 text-[10px] font-semibold text-revive">↗ 31%</span>
            </div>
            <div className="-mx-1 mt-2">
              <RecoveryArea data={SERIES} height={120} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {kpis.map(([l, v, tone]) => (
              <div key={l} className="rounded-xl border border-line bg-surface p-2.5">
                <div className="text-[9.5px] text-muted">{l}</div>
                <div className={cn("text-[16px] font-bold", tone)}>{v}</div>
              </div>
            ))}
          </div>
          <div className="rounded-xl border border-line bg-surface">
            {activity.map(([icon, name, what, amt, tone]) => (
              <div key={name} className="flex items-center gap-2.5 border-b border-line px-3 py-2 last:border-0">
                <span className={cn("grid size-6 place-items-center rounded-full [&_svg]:size-3", tone)}>{icon}</span>
                <span className="text-[11px] font-semibold">{name}</span>
                <span className="truncate text-[11px] text-muted">{what}</span>
                <span className="ml-auto text-[11px] font-semibold">{amt}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </BrowserFrame>
  );
}

/** Review queue: a decision the engine won't make on its own. */
export function ReviewSnapshot() {
  return (
    <BrowserFrame url="app.retryhawk.com/dashboard/reviews">
      <div className="flex min-h-[400px]">
        <MiniSidebar active="Review queue" />
        <div className="min-w-0 flex-1 space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div className="text-[15px] font-semibold">Review queue</div>
            <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[10px] font-semibold text-muted">3 waiting for you</span>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-3">
              <RiskMeter score={55} level="high" size={46} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold">Hana Brown · Business plan</div>
                <div className="text-[11px] text-muted">do_not_honor · Mastercard •••• 8812</div>
              </div>
              <div className="text-[18px] font-bold">$599.00</div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[11px]">
              <span className="text-muted">Sequence wanted: Smart retry #2</span>
              <span className="text-faint">→</span>
              <ActionPill action="retry" className="!py-0.5 !text-[10px]" />
            </div>
            <div className="mt-3 rounded-lg border border-amber/30 bg-amber-soft p-3">
              <div className="text-[11px] font-semibold text-[#8a5a0c]">Why this needs you</div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-ink-2">
                <li>• This retry would charge $599, above your review threshold of $300.</li>
                <li>• Stripe&apos;s own retries are also on, so the customer could be charged twice.</li>
              </ul>
            </div>
            <div className="mt-3 flex gap-2">
              <span className="flex-1 rounded-lg bg-ink py-2 text-center text-[11px] font-semibold text-paper">Approve retry of $599</span>
              <span className="flex-1 rounded-lg border border-line py-2 text-center text-[11px] font-semibold">Send card update email instead</span>
            </div>
            <div className="mt-2 flex items-center gap-1 text-[10px] text-muted">
              <Clock className="size-3" /> No answer in 48 hours: we send the email. We never charge or cancel on a timeout.
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-line bg-surface p-3">
              <div className="text-[10px] font-semibold text-muted">Checks the engine ran</div>
              {[
                ["Within card network limits", true],
                ["Consent for this channel", true],
                ["Customer's daytime", true],
                ["No overlapping provider retries", false],
              ].map(([l, ok]) => (
                <div key={l as string} className="mt-1.5 flex items-center gap-1.5 text-[10.5px]">
                  {ok ? <CheckCircle2 className="size-3 text-forest" /> : <XCircle className="size-3 text-ember" />}
                  {l}
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-line bg-surface p-3">
              <div className="text-[10px] font-semibold text-muted">Risk factors</div>
              {[
                ["High value invoice", 25],
                ["Provider retries enabled", 25],
                ["Repeated failures", 5],
              ].map(([l, pts]) => (
                <div key={l as string} className="mt-1.5 flex items-center gap-1.5 text-[10.5px]">
                  <span className="h-1 rounded-full bg-ember/70" style={{ width: (pts as number) * 1.4 }} />
                  <span className="flex-1">{l}</span>
                  <span className="font-semibold">+{pts}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </BrowserFrame>
  );
}

/** One payment's timeline, as seen by support. */
export function TimelineSnapshot() {
  const rows = [
    [<Webhook key="1" />, "Charge declined", "insufficient_funds · Visa •••• 4242", "Tue 02:11", "bg-ember-soft text-ember"],
    [<Clock key="2" />, "Instant retry held back", "Low odds at 2am, moved to payday", "Tue 02:12", "bg-paper-2 text-ink-2"],
    [<Mail key="3" />, "Friendly reminder sent", "From billing@northwind.io with card update link", "Wed 10:00", "bg-sky-soft text-[#1d6591]"],
    [<RefreshCw key="4" />, "Smart retry succeeded", "Payment captured, subscription kept", "Fri 09:14", "bg-revive text-night"],
  ] as const;
  return (
    <BrowserFrame url="app.retryhawk.com/dashboard/payments/in_8F2K">
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-[10px] tracking-wide text-muted uppercase">Invoice in_8F2K · Pro plan</div>
            <div className="text-[22px] font-bold">$249.00</div>
          </div>
          <span className="rounded-full bg-mint px-2.5 py-1 text-[11px] font-semibold text-forest">Recovered</span>
        </div>
        <ol className="space-y-3">
          {rows.map(([icon, title, detail, when, tone]) => (
            <li key={title} className="flex items-start gap-3">
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-full [&_svg]:size-3.5", tone)}>{icon}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-semibold">{title}</div>
                <div className="truncate text-[11px] text-muted">{detail}</div>
              </div>
              <span className="font-mono text-[10px] text-faint">{when}</span>
            </li>
          ))}
        </ol>
      </div>
    </BrowserFrame>
  );
}
