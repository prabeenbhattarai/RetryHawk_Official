"use client";

import { BellRing, CalendarClock, Check, CreditCard, RefreshCcw, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Avatar, Badge, Button, Card, CardBrand, CardHeader, Segmented, Skeleton, Switch, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { FLAGS, money, usd } from "@/lib/format";
import type { ExpiringCard } from "@/lib/types";

const FX: Record<string, number> = { USD: 1, AUD: 0.66, GBP: 1.27, EUR: 1.08, INR: 0.012, CAD: 0.73, BRL: 0.19, NZD: 0.6 };

export default function PreDunningPage() {
  const { data, setData } = useApi<ExpiringCard[]>("/api/predunning");
  const toast = useToast();
  const [filter, setFilter] = useState<"all" | "7" | "14" | "30">("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [cadence, setCadence] = useState({ d30: true, d14: true, d7: true, sms: false });

  const list = useMemo(() => (data ?? []).filter((e) => filter === "all" || e.daysLeft <= Number(filter)), [data, filter]);
  const atRisk = (data ?? []).filter((e) => e.status !== "updated").reduce((a, e) => a + e.mrr * (FX[e.currency] ?? 1), 0);
  const saved = (data ?? []).filter((e) => e.status === "updated");

  async function act(e: ExpiringCard, action: "remind" | "updated") {
    setBusy(e.id + action);
    const r = await api<ExpiringCard>(`/api/predunning/${e.id}`, { json: { action } });
    setData((d) => d?.map((x) => (x.id === r.id ? r : x)));
    setBusy(null);
    toast({ kind: "success", title: action === "remind" ? `Reminder sent to ${e.customer.name}` : `${e.customer.name}'s card marked updated` });
  }

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Pre-dunning"
        subtitle="Catch expiring cards before they fail. Customers get reminders 30, 14 and 7 days before expiry with a one-click update link."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<Send className="size-3.5" />}
            onClick={async () => {
              const pending = list.filter((e) => e.status === "pending");
              for (const e of pending) await act(e, "remind");
              if (!pending.length) toast({ kind: "info", title: "Everyone in view has been reminded" });
            }}
          >
            Remind all pending
          </Button>
        }
      />

      <div className="mb-4 grid gap-4 md:grid-cols-4">
        <Stat icon={<CalendarClock />} label="Cards expiring (45d)" value={data ? String(data.length) : null} />
        <Stat icon={<CreditCard />} label="MRR on expiring cards" value={data ? usd(atRisk / 100) : null} tone="ember" />
        <Stat icon={<Check />} label="Updated before failing" value={data ? String(saved.length) : null} tone="forest" />
        <Stat icon={<RefreshCcw />} label="Network auto-updater" value={data ? `${data.filter((e) => e.autoUpdaterEligible).length} eligible` : null} tone="iris" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All" },
                { value: "7", label: "≤ 7 days" },
                { value: "14", label: "≤ 14 days" },
                { value: "30", label: "≤ 30 days" },
              ]}
            />
            <span className="text-xs text-muted">{list.length} customers</span>
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] tracking-wide text-faint uppercase">
                <th className="py-2.5 pl-4 font-medium">Customer</th>
                <th className="py-2.5 font-medium">Card</th>
                <th className="py-2.5 font-medium">Expires</th>
                <th className="py-2.5 font-medium">Reminders</th>
                <th className="py-2.5 text-right font-medium">MRR</th>
                <th className="py-2.5 pr-4 text-right font-medium" />
              </tr>
            </thead>
            <tbody>
              {!data && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={6} className="px-4 py-3"><Skeleton className="h-6" /></td></tr>)}
              {list.map((e) => (
                <tr key={e.id} className="border-b border-line last:border-0 hover:bg-paper/60">
                  <td className="py-2.5 pl-4">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={e.customer.name} size={28} />
                      <div>
                        <div className="font-medium">
                          {e.customer.name} <span className="text-xs">{FLAGS[e.customer.country]}</span>
                        </div>
                        <div className="text-xs text-muted">{e.customer.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5">
                    <CardBrand brand={e.card.brand} last4={e.card.last4} />
                    {e.autoUpdaterEligible && <div className="mt-0.5 text-[10px] text-iris">Auto-updater eligible</div>}
                  </td>
                  <td className="py-2.5">
                    <div className={cn("num font-medium", e.daysLeft <= 7 ? "text-ember" : e.daysLeft <= 14 ? "text-amber" : "text-ink-2")}>in {e.daysLeft} days</div>
                    <div className="text-[11px] text-faint">
                      {String(e.card.expMonth).padStart(2, "0")}/{e.card.expYear}
                    </div>
                  </td>
                  <td className="py-2.5">
                    <div className="flex gap-1">
                      {[30, 14, 7].map((d) => (
                        <span key={d} className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium num", e.remindersSent.includes(d) ? "bg-mint text-forest" : "bg-paper-2 text-faint")}>
                          {d}d
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="num py-2.5 text-right">{money(e.mrr, e.currency)}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {e.status === "updated" ? (
                      <Badge tone="green" dot>
                        Updated
                      </Badge>
                    ) : (
                      <div className="flex justify-end gap-1.5">
                        <Button size="xs" variant="secondary" icon={<BellRing className="size-3" />} loading={busy === e.id + "remind"} onClick={() => act(e, "remind")}>
                          Remind
                        </Button>
                        <Button size="xs" variant="ghost" loading={busy === e.id + "updated"} onClick={() => act(e, "updated")} title="Simulate the customer updating their card">
                          <Check className="size-3" />
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Reminder cadence" subtitle="Applies to all customers with expiring cards" />
            <div className="space-y-3 px-5 pb-5 text-[13px]">
              {(
                [
                  ["d30", "30 days before expiry", "Email · gentle heads-up"],
                  ["d14", "14 days before expiry", "Email · with update link"],
                  ["d7", "7 days before expiry", "Email · last reminder"],
                  ["sms", "SMS on day 7", "Requires SMS consent"],
                ] as const
              ).map(([k, l, s]) => (
                <div key={k} className="flex items-center justify-between">
                  <div>
                    <div className="font-medium">{l}</div>
                    <div className="text-[11px] text-muted">{s}</div>
                  </div>
                  <Switch checked={cadence[k]} onChange={(v) => { setCadence({ ...cadence, [k]: v }); toast({ kind: "success", title: "Cadence updated" }); }} />
                </div>
              ))}
            </div>
          </Card>
          <Card className="dots-dark bg-night p-5 text-white">
            <div className="text-xs text-revive">Why it matters</div>
            <p className="mt-2 text-[13px] leading-relaxed text-white/80">
              Expired cards cause roughly <b className="text-white">1 in 4</b> failed renewals. Fixing them before the charge avoids the failure entirely: no retry, no dunning email, no access interruption.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, tone = "neutral" }: { icon: React.ReactNode; label: string; value: string | null; tone?: "neutral" | "ember" | "forest" | "iris" }) {
  const t = { neutral: "bg-paper-2 text-ink-2", ember: "bg-ember-soft text-ember", forest: "bg-mint text-forest", iris: "bg-iris-soft text-iris" }[tone];
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className={cn("grid size-7 place-items-center rounded-lg [&_svg]:size-3.5", t)}>{icon}</span>
        {label}
      </div>
      <div className="mt-3 font-display text-[28px] leading-none num">{value ?? <Skeleton className="h-7 w-20" />}</div>
    </Card>
  );
}
