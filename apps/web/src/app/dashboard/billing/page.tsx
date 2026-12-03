"use client";

import { Check, Download, Sparkles } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, CardBrand, CardHeader, Modal, Segmented, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import { usd } from "@/lib/format";
import type { OverviewData, Settings } from "@/lib/types";

type PlanId = Settings["merchant"]["plan"];
const PLANS: { id: PlanId | "enterprise"; name: string; price: number | null; tagline: string; mrr: string; features: string[] }[] = [
  { id: "starter", name: "Starter", price: 29, tagline: "For early SaaS", mrr: "< $10k MRR", features: ["1 provider connection", "Email dunning", "Pre-dunning", "Recovery dashboard"] },
  { id: "growth", name: "Growth", price: 79, tagline: "Most popular", mrr: "$10k to $50k MRR", features: ["Everything in Starter", "SMS & WhatsApp", "A/B tests", "Slack alerts", "Multi-language"] },
  { id: "scale", name: "Scale", price: 199, tagline: "For scaling teams", mrr: "$50k to $250k MRR", features: ["Everything in Growth", "Multiple connections", "In-app SDK", "CRM integrations", "Priority support"] },
  { id: "performance", name: "Performance", price: null, tagline: "Pay on results", mrr: "Any size", features: ["12% of recovered revenue", "All Growth features", "No flat fee", "Cancel anytime"] },
  { id: "enterprise", name: "Enterprise", price: null, tagline: "Custom", mrr: "$250k+ MRR", features: ["SSO / SAML", "SLA & DPA", "Data residency", "Dedicated CSM"] },
];

export default function BillingPage() {
  const { data, setData } = useApi<Settings>("/api/settings");
  const { data: ov } = useApi<OverviewData>("/api/overview?range=30d");
  const toast = useToast();
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [target, setTarget] = useState<(typeof PLANS)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const current = data?.merchant.plan ?? "growth";
  const cur = PLANS.find((p) => p.id === current)!;
  const recovered = (ov?.kpis.recovered ?? 0) / 100;
  const cost = current === "performance" ? recovered * 0.12 : cur.price ?? 0;

  async function change() {
    if (!target || !data) return;
    if (target.id === "enterprise") {
      toast({ kind: "success", title: "Our team will reach out within one business day" });
      setTarget(null);
      return;
    }
    setBusy(true);
    const r = await api<Settings>("/api/settings", { method: "PATCH", json: { merchant: { ...data.merchant, plan: target.id } } });
    setData(r);
    setBusy(false);
    setTarget(null);
    notifyChange();
    toast({ kind: "success", title: `Switched to ${target.name}`, body: "Prorated on your next invoice." });
  }

  return (
    <div className="mx-auto max-w-[1300px]">
      <PageHeader title="Plan & billing" subtitle="Simple pricing that pays for itself. Billed via Stripe in USD, EUR, GBP, AUD or INR." />

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="dots-dark overflow-hidden bg-night text-white">
          <div className="p-6">
            <div className="flex items-center gap-2 text-xs text-white/60">
              Current plan <Badge tone="lime">{cur.name}</Badge>
            </div>
            <div className="mt-3 flex items-end gap-6">
              <div>
                <div className="font-display text-[54px] leading-none">{current === "performance" ? "12%" : `$${cur.price}`}</div>
                <div className="mt-1 text-xs text-white/50">{current === "performance" ? "of recovered revenue" : "per month · renews Jan 2"}</div>
              </div>
              <div className="mb-1 h-12 w-px bg-white/10" />
              <div>
                <div className="flex items-center gap-1.5 text-xs text-revive">
                  <Sparkles className="size-3" /> Return on plan · 30 days
                </div>
                <div className="font-display text-[40px] leading-none text-revive">{cost ? Math.round(recovered / cost) : 0}×</div>
                <div className="mt-1 text-xs text-white/50">
                  {usd(recovered)} recovered for {usd(cost)}
                </div>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 border-t border-white/10 text-center text-xs">
            {[
              ["Connections", "1 / 1"],
              ["SMS this month", "212 / 1,000"],
              ["Team seats", `${data?.team.length ?? 3} / 5`],
            ].map(([l, v]) => (
              <div key={l} className="border-r border-white/10 py-3 last:border-0">
                <div className="font-semibold num">{v}</div>
                <div className="text-white/45">{l}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Payment method & invoices" />
          <div className="px-5 pb-2">
            <div className="flex items-center justify-between rounded-xl border border-line p-3">
              <CardBrand brand="visa" last4="4242" />
              <span className="text-xs text-muted">Expires 08/28</span>
              <Button size="xs" variant="secondary" onClick={() => toast({ kind: "info", title: "Opens Stripe Billing Portal in production" })}>
                Update
              </Button>
            </div>
          </div>
          <ul className="divide-y divide-line px-5 pb-3">
            {["Dec 2", "Nov 2", "Oct 2", "Sep 2"].map((d, i) => (
              <li key={d} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className="flex-1">{d}, 2026</span>
                <Badge tone="green">Paid</Badge>
                <span className="num w-16 text-right">${i === 3 ? 29 : 79}.00</span>
                <button className="cursor-pointer text-muted hover:text-ink" onClick={() => toast({ kind: "info", title: "Invoice PDF downloads in production" })}>
                  <Download className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-8 mb-4 flex items-end justify-between">
        <div>
          <h2 className="font-display text-[26px]">Compare plans</h2>
          <p className="text-xs text-muted">Every plan includes a 14-day trial, or stays free until we recover your first $500.</p>
        </div>
        <Segmented value={cycle} onChange={setCycle} options={[{ value: "monthly", label: "Monthly" }, { value: "annual", label: "Annual · 2 months free" }]} />
      </div>
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {PLANS.map((p) => {
          const isCur = p.id === current;
          return (
            <Card key={p.id} className={cn("flex flex-col p-5", p.id === "growth" && "ring-2 ring-revive", isCur && "border-ink")}>
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-semibold">{p.name}</span>
                {p.id === "growth" && <Badge tone="lime">Popular</Badge>}
              </div>
              <div className="text-[11px] text-faint">{p.mrr}</div>
              <div className="mt-4 font-display text-[36px] leading-none">
                {p.price ? `$${cycle === "annual" ? Math.round((p.price * 10) / 12) : p.price}` : p.id === "performance" ? "12%" : "Custom"}
                {p.price && <span className="font-sans text-xs text-muted"> /mo</span>}
              </div>
              <ul className="mt-4 flex-1 space-y-2">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2 text-xs text-ink-2">
                    <Check className="mt-0.5 size-3.5 shrink-0 text-forest" /> {f}
                  </li>
                ))}
              </ul>
              <Button className="mt-5 w-full" variant={isCur ? "secondary" : p.id === "growth" ? "revive" : "primary"} disabled={isCur} onClick={() => setTarget(p)}>
                {isCur ? "Current plan" : p.id === "enterprise" ? "Talk to us" : "Switch"}
              </Button>
            </Card>
          );
        })}
      </div>

      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={target?.id === "enterprise" ? "Talk to sales" : `Switch to ${target?.name}?`}
        subtitle={target?.id === "enterprise" ? "We'll set up SSO, DPA and a custom SLA." : "Changes apply immediately and are prorated on your next invoice."}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={change}>
              {target?.id === "enterprise" ? "Request a call" : "Confirm switch"}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          {target?.price ? `$${target.price}/month` : target?.id === "performance" ? "12% of revenue RetryHawk recovers, billed monthly." : "Custom pricing."}
        </p>
      </Modal>
    </div>
  );
}
