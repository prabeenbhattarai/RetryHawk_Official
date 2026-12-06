"use client";

import { Download, ExternalLink, Receipt } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, Segmented, Skeleton, cn } from "@/components/ui";
import { useApi } from "@/lib/client";

type Balance = {
  period: { from: string; to: string };
  plan: { id: string; name: string; feePct: number; priceCents: number };
  totals: {
    recoveredUsdCents: number;
    byRetryHawkUsdCents: number;
    byCustomerUsdCents: number;
    waivedUsdCents: number;
    feeUsdCents: number;
    netUsdCents: number;
    payments: number;
    creditsGranted: number;
    creditsUsed: number;
    creditBalance: number;
    waiverLeftCents: number;
  };
  fees: { id: string; paymentId: string; customer: string; invoice: string; recoveredAt: string; amountMinor: number; currency: string; usdCents: number; waivedCents: number; feePct: number; feeCents: number; recoveredBy: string; status: string }[];
  usage: { reason: string; label: string; credits: number; count: number }[];
  credits: { id: string; at: string; delta: number; balanceAfter: number; reason: string; label: string; paymentId: string | null; note: string | null }[];
  invoices: { id: string; number: string | null; date: string; totalCents: number; status: string | null; url: string | null; lines: string[] }[];
  adjustments: { date: string; amountCents: number; description: string | null }[];
  stripeNote: string | null;
};

type Range = "month" | "last" | "90d" | "year";

function rangeOf(r: Range) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const mo = now.getUTCMonth();
  if (r === "last") return { from: new Date(Date.UTC(y, mo - 1, 1)), to: new Date(Date.UTC(y, mo, 1)) };
  if (r === "90d") return { from: new Date(now.getTime() - 90 * 86_400_000), to: new Date(now.getTime() + 60_000) };
  if (r === "year") return { from: new Date(Date.UTC(y, 0, 1)), to: new Date(Date.UTC(y + 1, 0, 1)) };
  return { from: new Date(Date.UTC(y, mo, 1)), to: new Date(Date.UTC(y, mo + 1, 1)) };
}

const usd = (c: number) => `${c < 0 ? "-" : ""}$${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const native = (minor: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const BY: Record<string, string> = { retry: "Smart retry", email: "Email reminder", sms: "SMS", whatsapp: "WhatsApp", card_update: "Card update link", organic: "Customer paid on their own", manual: "Marked paid by hand" };

export default function BalancePage() {
  const [range, setRange] = useState<Range>("month");
  const { from, to } = useMemo(() => rangeOf(range), [range]);
  const qs = `from=${from.toISOString()}&to=${to.toISOString()}`;
  const { data } = useApi<Balance>(`/api/balance?${qs}`);
  const t = data?.totals;

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader
        eyebrow={data ? `${day(data.period.from)} to ${day(new Date(new Date(data.period.to).getTime() - 1).toISOString())}` : "Balance"}
        title="Balance summary"
        subtitle="What RetryHawk recovered for you, exactly how each fee was worked out, where every credit went, and what you were billed."
        actions={
          <>
            <Segmented value={range} onChange={setRange} options={[{ value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "90d", label: "90 days" }, { value: "year", label: "This year" }]} />
            <a href={`/api/balance/export?${qs}`}>
              <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />}>
                CSV
              </Button>
            </a>
          </>
        }
      />

      {!data || !t ? (
        <Skeleton className="h-[480px] w-full rounded-2xl" />
      ) : (
        <>
          {/* Money flow */}
          <div className="dots-dark relative overflow-hidden rounded-2xl bg-night p-6 text-white shadow-pop">
            <div className="relative grid gap-6 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
              <Stat label="Recovered" value={usd(t.recoveredUsdCents)} sub={`${t.payments} payment${t.payments === 1 ? "" : "s"} · ${usd(t.byCustomerUsdCents)} paid by customers on their own (no fee)`} />
              <span className="hidden text-2xl text-white/30 md:block">−</span>
              <Stat label="RetryHawk fees" value={usd(t.feeUsdCents)} sub={`${usd(t.waivedUsdCents)} recovered fee-free · ${data.plan.feePct || 0}% on ${data.plan.name}`} />
              <span className="hidden text-2xl text-white/30 md:block">=</span>
              <Stat label="Net to you" value={usd(t.netUsdCents)} sub="stays in your Stripe account; fees are billed on your RetryHawk invoice" accent />
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Credits used" value={t.creditsUsed.toLocaleString()} />
            <Tile label="Credits added" value={t.creditsGranted.toLocaleString()} />
            <Tile label="Credits left now" value={t.creditBalance.toLocaleString()} />
            <Tile label="Fee-free allowance left" value={usd(t.waiverLeftCents)} />
          </div>

          {/* Recovered payments with the fee calculation */}
          <Card className="mt-4 overflow-hidden">
            <div className="px-5 pt-4 pb-3">
              <div className="text-[15px] font-semibold">Recovered payments and fees</div>
              <div className="text-[12px] text-muted">Amounts are converted to USD for the fee. The first $100 RetryHawk recovers for you is fee-free.</div>
            </div>
            {data.fees.length === 0 ? (
              <Empty text="No recovered payments in this period." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="border-y border-line bg-paper-2/50 text-left text-[11px] text-muted">
                    <tr>
                      <th className="px-5 py-2 font-medium">Recovered</th>
                      <th className="py-2 font-medium">Customer</th>
                      <th className="py-2 font-medium">How</th>
                      <th className="py-2 text-right font-medium">Amount</th>
                      <th className="py-2 pl-6 font-medium">Fee calculation</th>
                      <th className="px-5 py-2 text-right font-medium">Fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.fees.map((f) => (
                      <tr key={f.id} className="align-top">
                        <td className="px-5 py-2.5 whitespace-nowrap text-muted">{day(f.recoveredAt)}</td>
                        <td className="py-2.5">
                          <Link href={`/dashboard/payments/${f.paymentId}`} className="font-medium hover:underline">
                            {f.customer}
                          </Link>
                          <div className="font-mono text-[10px] text-faint">{f.invoice}</div>
                        </td>
                        <td className="py-2.5 text-muted">{BY[f.recoveredBy] ?? f.recoveredBy}</td>
                        <td className="py-2.5 text-right whitespace-nowrap num">
                          {native(f.amountMinor, f.currency)}
                          {f.currency !== "USD" && <div className="text-[11px] text-faint">≈ {usd(f.usdCents)}</div>}
                        </td>
                        <td className="py-2.5 pl-6 text-[12px] text-ink-2">{calc(f)}</td>
                        <td className="px-5 py-2.5 text-right font-semibold whitespace-nowrap num">
                          {usd(f.feeCents)}
                          <div className="mt-0.5">
                            <Badge tone={f.status === "billed" ? "green" : f.status === "pending" ? "amber" : "neutral"}>{STATUS[f.status] ?? f.status}</Badge>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-line bg-paper-2/40 font-semibold">
                    <tr>
                      <td className="px-5 py-2.5" colSpan={3}>
                        Total
                      </td>
                      <td className="py-2.5 text-right num">{usd(t.recoveredUsdCents)}</td>
                      <td className="py-2.5 pl-6 text-[12px] font-normal text-muted">{usd(t.waivedUsdCents)} fee-free</td>
                      <td className="px-5 py-2.5 text-right num">{usd(t.feeUsdCents)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </Card>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {/* Credits */}
            <Card className="overflow-hidden">
              <div className="px-5 pt-4 pb-3">
                <div className="text-[15px] font-semibold">Where credits went</div>
                <div className="text-[12px] text-muted">Only real work costs credits; planning and practice mode are free.</div>
              </div>
              {data.usage.length === 0 ? (
                <Empty text="No credits used in this period." />
              ) : (
                <table className="w-full border-t border-line text-[13px]">
                  <tbody className="divide-y divide-line">
                    {data.usage.map((u) => (
                      <tr key={u.reason}>
                        <td className="px-5 py-2">{u.label}</td>
                        <td className="py-2 text-right text-muted num">{u.count}×</td>
                        <td className="px-5 py-2 text-right font-semibold num">{u.credits.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <details className="border-t border-line">
                <summary className="cursor-pointer px-5 py-3 text-[12px] font-medium text-muted hover:text-ink">Every credit entry ({data.credits.length})</summary>
                <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
                  {data.credits.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-5 py-2 text-[12px]">
                      <span className="w-[86px] shrink-0 text-faint">{day(c.at)}</span>
                      <span className="min-w-0 flex-1 truncate">
                        {c.label}
                        {c.note && <span className="text-faint"> · {c.note}</span>}
                      </span>
                      <span className={cn("w-14 text-right font-semibold num", c.delta > 0 ? "text-forest" : "text-ink")}>{c.delta > 0 ? `+${c.delta}` : c.delta}</span>
                      <span className="w-16 text-right text-faint num">{c.balanceAfter}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </Card>

            {/* Invoices */}
            <Card className="overflow-hidden">
              <div className="px-5 pt-4 pb-3">
                <div className="flex items-center gap-2 text-[15px] font-semibold">
                  <Receipt className="size-4" /> RetryHawk invoices
                </div>
                <div className="text-[12px] text-muted">Your plan, credit packs and success fees, from Stripe.</div>
              </div>
              {data.stripeNote && <p className="mx-5 mb-3 rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#8a5a0c]">{data.stripeNote}</p>}
              {data.invoices.length === 0 && data.adjustments.length === 0 ? (
                <Empty text="No invoices in this period." />
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {data.invoices.map((i) => (
                    <li key={i.id} className="px-5 py-3 text-[13px]">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{i.number ?? "Draft"}</span>
                        <Badge tone={i.status === "paid" ? "green" : i.status === "open" ? "amber" : "neutral"}>{i.status}</Badge>
                        <span className="flex-1 text-right font-semibold num">{usd(i.totalCents)}</span>
                        {i.url && (
                          <a href={i.url} target="_blank" rel="noreferrer" className="text-muted hover:text-ink" aria-label="Open invoice">
                            <ExternalLink className="size-3.5" />
                          </a>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-faint">{day(i.date)}</div>
                      {i.lines.length > 0 && <ul className="mt-1 text-[11px] text-muted">{i.lines.map((l) => <li key={l}>· {l}</li>)}</ul>}
                    </li>
                  ))}
                  {data.adjustments.map((a) => (
                    <li key={a.date} className="flex items-center gap-2 px-5 py-3 text-[13px]">
                      <span className="flex-1">{a.description ?? "Account credit"}</span>
                      <span className="font-semibold text-forest num">{usd(a.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* How it's calculated */}
          <Card className="mt-4 p-6">
            <div className="text-[15px] font-semibold">How this is calculated</div>
            <ol className="mt-3 grid gap-3 text-[13px] text-ink-2 md:grid-cols-2">
              <li>
                <b>1. Only what RetryHawk recovered is charged.</b> A payment counts when a RetryHawk retry, reminder, card-update or authentication link led to it being paid. If the customer paid on their own, there&apos;s no fee.
              </li>
              <li>
                <b>2. Converted to USD.</b> Each recovered amount is converted to US dollars at the rate on the day it was recovered.
              </li>
              <li>
                <b>3. First $100 free.</b> The first $100 RetryHawk recovers for you has no fee; the table shows how much of each payment fell inside it.
              </li>
              <li>
                <b>4. Plan percent on the rest.</b> {data.plan.name === "Free" ? "Starter 4%, Growth 2.5%, Scale 1.5%" : `${data.plan.feePct}% on ${data.plan.name}`} of the amount after the fee-free part, rounded to the cent. Fees are added to your next RetryHawk invoice; your recovered money stays in your Stripe account.
              </li>
            </ol>
            <Link href="/docs/pricing" target="_blank" className="mt-4 inline-flex items-center gap-1 text-[12px] font-medium text-forest hover:underline">
              Pricing explained, with examples <ExternalLink className="size-3" />
            </Link>
          </Card>
        </>
      )}
    </div>
  );
}

const STATUS: Record<string, string> = { billed: "On invoice", pending: "Next invoice", waived: "Fee-free", no_fee: "No fee" };

function calc(f: Balance["fees"][number]) {
  if (f.status === "no_fee") return f.recoveredBy === "organic" ? "Customer paid on their own: no fee" : "Recovery wasn't running on a plan: no fee";
  const after = f.usdCents - f.waivedCents;
  const parts = [usd(f.usdCents)];
  if (f.waivedCents) parts.push(`− ${usd(f.waivedCents)} fee-free = ${usd(after)}`);
  parts.push(`× ${f.feePct}% = ${usd(f.feeCents)}`);
  return parts.join(" ");
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div>
      <div className="text-xs text-white/55">{label}</div>
      <div className={cn("font-display mt-1 text-[34px] leading-none num", accent && "text-revive")}>{value}</div>
      <div className="mt-1.5 text-[11px] text-white/50">{sub}</div>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="font-display mt-1 text-[24px] leading-none text-ink num">{value}</div>
    </Card>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="border-t border-line px-5 py-10 text-center text-[12px] text-faint">{text}</div>;
}
