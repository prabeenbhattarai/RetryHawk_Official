"use client";

import { ArrowRight, Check, Coins, CreditCard, Gift, Receipt, ShieldCheck, Sparkles, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CREDIT_COST, CREDIT_LABEL, FEE_WAIVER_USD_CENTS, PAID_PLANS, PLANS, TOP_UP, TRIAL, type CreditReason, type PlanId } from "@retryhawk/core";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";

type Billing = {
  plan: PlanId;
  status: string | null;
  active: boolean;
  trialEndsAt: string | null;
  renewsAt: string | null;
  credits: number;
  usedThisMonth: number;
  waiverLeftCents: number;
  canManage: boolean;
  billingReady: boolean;
  hasCustomer: boolean;
};

const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function BillingPage() {
  const { data } = useApi<Billing>("/api/billing");
  const toast = useToast();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("checkout") === "success") toast({ kind: "success", title: "You're subscribed", body: "Your plan is active. Go to Live activity and start recovering." });
    if (q.get("topup") === "success") toast({ kind: "success", title: `${TOP_UP.credits} credits added` });
    if (q.get("changed")) toast({ kind: "success", title: `Switched to ${PLANS[q.get("changed") as PlanId]?.name ?? "your new plan"}` });
    if (q.size) window.history.replaceState(null, "", window.location.pathname);
  }, [toast]);

  async function go(path: string, json: object = {}) {
    try {
      const r = await api<{ url: string }>(path, { json });
      window.location.href = r.url;
      await new Promise(() => {}); // keep the button spinning while the browser leaves
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    }
  }

  if (!data) return <Skeleton className="mx-auto h-[520px] max-w-[1200px] rounded-2xl" />;
  const plan = PLANS[data.plan] ?? PLANS.free;
  const monthly = plan.credits || 1;
  const usedPct = Math.min(100, Math.round((data.usedThisMonth / monthly) * 100));
  const firstTime = !data.trialEndsAt && !data.hasCustomer;

  return (
    <div className="mx-auto max-w-[1200px]">
      <PageHeader
        eyebrow="Billing"
        title="Plan & billing"
        subtitle="Connecting Stripe, planning and analytics are free. A plan lets RetryHawk actually recover payments: it includes monthly credits, and a small fee applies only to payments RetryHawk recovers."
        actions={
          <Link href="/dashboard/balance">
            <Button variant="secondary" size="sm" icon={<Receipt className="size-3.5" />}>
              Balance summary
            </Button>
          </Link>
        }
      />

      {!data.billingReady && <p className="mb-4 rounded-xl bg-amber-soft px-4 py-3 text-[13px] text-[#8a5a0c]">Billing isn&apos;t set up on this server yet (STRIPE_SECRET_KEY), so plans can&apos;t be bought here.</p>}

      {/* Current plan */}
      <div className="dots-dark relative overflow-hidden rounded-2xl bg-night p-6 text-white shadow-pop">
        <div className="pointer-events-none absolute -top-20 -right-16 size-72 rounded-full bg-revive/10 blur-3xl" />
        <div className="relative grid gap-6 lg:grid-cols-[1.2fr_1fr_1fr]">
          <div>
            <div className="text-xs text-white/55">Current plan</div>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-display text-[40px] leading-none">{plan.name}</span>
              {data.status === "trialing" && <span className="rounded-full bg-revive/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-revive uppercase">Trial</span>}
              {data.status === "past_due" && <span className="rounded-full bg-ember/20 px-2 py-0.5 text-[10px] font-bold text-[#ff9e8b] uppercase">Payment due</span>}
            </div>
            <div className="mt-2 text-[13px] text-white/65">
              {data.plan === "free"
                ? "Recovery isn't running. Choose a plan below to start."
                : data.status === "trialing" && data.trialEndsAt
                  ? `Free trial until ${date(data.trialEndsAt)}, then ${usd(plan.priceCents)}/month.`
                  : data.renewsAt
                    ? `${usd(plan.priceCents)}/month · renews ${date(data.renewsAt)}`
                    : `${usd(plan.priceCents)}/month`}
            </div>
            {data.canManage && data.hasCustomer && (
              <Button variant="dark" size="sm" className="mt-4" icon={<CreditCard className="size-3.5" />} onClick={() => go("/api/billing/portal")}>
                Cards, invoices & cancel
              </Button>
            )}
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/55">
              <Coins className="size-3.5 text-revive" /> Credits left
            </div>
            <div className="font-display mt-1 text-[40px] leading-none num">{data.credits.toLocaleString()}</div>
            {plan.credits > 0 && (
              <>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-revive" style={{ width: `${usedPct}%` }} />
                </div>
                <div className="mt-1.5 text-[11px] text-white/55">
                  {data.usedThisMonth.toLocaleString()} used this month of {plan.credits.toLocaleString()} included
                </div>
              </>
            )}
            {data.active && data.canManage && (
              <Button variant="revive" size="sm" className="mt-3" icon={<Zap className="size-3.5" />} onClick={() => go("/api/billing/topup")}>
                Buy {TOP_UP.credits} credits · {usd(TOP_UP.priceCents)}
              </Button>
            )}
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/55">
              <Gift className="size-3.5 text-revive" /> Fee-free allowance
            </div>
            <div className="font-display mt-1 text-[40px] leading-none num">{usd(data.waiverLeftCents)}</div>
            <div className="mt-2 text-[12px] text-white/60">
              left of the first {usd(FEE_WAIVER_USD_CENTS)} recovered. After that, {plan.feePct || PLANS.starter.feePct}% of each payment RetryHawk recovers
              {data.plan === "free" ? " on Starter (less on bigger plans)" : ""}.
            </div>
          </div>
        </div>
      </div>

      {/* Plans */}
      <div className="mt-8 mb-3 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[24px] tracking-tight text-ink">Choose how much recovery you need</h2>
          <p className="text-[13px] text-muted">
            {firstTime ? `Every plan starts with a ${TRIAL.days}-day free trial and ${TRIAL.credits} credits. Cancel any time.` : "Switch any time; Stripe prorates the difference."}
          </p>
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {PAID_PLANS.map((id) => {
          const p = PLANS[id];
          const current = data.plan === id && data.active;
          const popular = id === "growth";
          return (
            <Card key={id} className={cn("relative flex flex-col p-6", popular && "border-forest/40 ring-4 ring-revive/25", current && "border-forest")}>
              {popular && <span className="absolute -top-3 left-6 rounded-full bg-ink px-2.5 py-1 text-[10px] font-bold tracking-wide text-revive uppercase">Most popular</span>}
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold">{p.name}</span>
                {current && <Badge tone="green">Current</Badge>}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="font-display text-[40px] leading-none text-ink">{usd(p.priceCents)}</span>
                <span className="text-[13px] text-muted">/month</span>
              </div>
              <p className="mt-2 min-h-[40px] text-[12px] text-muted">{p.blurb}</p>
              <ul className="mt-4 flex-1 space-y-2 text-[13px]">
                {[
                  `${p.credits.toLocaleString()} credits a month`,
                  `${p.feePct}% fee on payments RetryHawk recovers`,
                  `Up to ${p.stepsPerHour} recovery steps an hour`,
                  "Smart retries, email reminders, card-update links",
                  ...(p.features.paydayLearning ? ["Learns each customer's payday"] : []),
                  ...(p.features.sms ? ["SMS and WhatsApp (when connected)"] : []),
                  ...(p.features.reviewRules ? ["Custom owner-review rules"] : []),
                ].map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-forest" /> {f}
                  </li>
                ))}
              </ul>
              {data.canManage ? (
                <Button className="mt-6 w-full" variant={popular ? "primary" : "secondary"} disabled={current || !data.billingReady} onClick={() => go("/api/billing/checkout", { plan: id })}>
                  {current ? "Your plan" : data.active ? `Switch to ${p.name}` : firstTime ? `Start ${TRIAL.days}-day trial` : `Choose ${p.name}`}
                  {!current && <ArrowRight className="size-4" />}
                </Button>
              ) : (
                <p className="mt-6 text-center text-[12px] text-muted">Only the account owner can change the plan.</p>
              )}
            </Card>
          );
        })}
      </div>

      {/* How credits work */}
      <div className="mt-8 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-6">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <Sparkles className="size-4 text-forest" /> What uses credits
          </div>
          <p className="mt-1 text-[12px] text-muted">Only real work costs credits. Planning, practice mode and analytics are always free.</p>
          <table className="mt-4 w-full text-[13px]">
            <tbody className="divide-y divide-line">
              {(Object.keys(CREDIT_COST) as CreditReason[]).map((k) => (
                <tr key={k}>
                  <td className="py-2">{CREDIT_LABEL[k]}</td>
                  <td className="py-2 text-right font-semibold num">
                    {CREDIT_COST[k]} credit{CREDIT_COST[k] === 1 ? "" : "s"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[12px] text-muted">A typical failed payment uses about 9 to 13 credits from failure to recovery. Unused plan credits roll over for one month. If credits run out, recovery pauses until you add more; nothing is lost.</p>
        </Card>
        <Card className="p-6">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <ShieldCheck className="size-4 text-forest" /> Our promises
          </div>
          <ul className="mt-4 space-y-3 text-[13px] text-ink-2">
            <li>
              <b>Free until you&apos;re sure.</b> Connect Stripe and see every failed payment and the full recovery plan before paying anything.
            </li>
            <li>
              <b>{TRIAL.days}-day free trial</b> with {TRIAL.credits} credits on your first plan.
            </li>
            <li>
              <b>No fee on your first {usd(FEE_WAIVER_USD_CENTS)} recovered.</b>
            </li>
            <li>
              <b>No fee when customers pay on their own.</b> We only charge when RetryHawk recovered the payment.
            </li>
            <li>
              <b>Recovery guarantee.</b> If we recover less than your plan price in a month, that month comes back as credit on your next invoice.
            </li>
          </ul>
          <Link href="/docs/pricing" target="_blank" className="mt-4 inline-flex items-center gap-1 text-[12px] font-medium text-forest hover:underline">
            How pricing works, with examples <ArrowRight className="size-3" />
          </Link>
        </Card>
      </div>
    </div>
  );
}
