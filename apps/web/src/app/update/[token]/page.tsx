"use client";

import { CheckCircle2, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Button, CardBrand } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { money } from "@/lib/format";
import type { Card, PaymentStatus, Settings } from "@/lib/types";

type Token = { id: string; customer: string; amount: number; currency: string; plan: string; card: Card; status: PaymentStatus; category: string; brand: Settings["branding"] };

// Customer-facing page linked from reminder emails/SMS. In production this
// redirects to the provider-hosted Billing Portal. Card data never touches us.
export default function UpdateCardPage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, setData } = useApi<Token>(`/api/update/${token}`);
  const [stage, setStage] = useState<"intro" | "portal" | "processing" | "done">("intro");

  if (error)
    return (
      <Shell>
        <div className="text-center">
          <h1 className="text-xl font-semibold">This link has expired</h1>
          <p className="mt-2 text-sm text-muted">Please contact support for a new link.</p>
        </div>
      </Shell>
    );
  if (!data)
    return (
      <Shell>
        <Loader2 className="mx-auto size-6 animate-spin text-muted" />
      </Shell>
    );

  const b = data.brand;
  const paid = data.status === "recovered" || stage === "done";
  const sca = data.category === "AUTH_REQUIRED";

  async function complete() {
    setStage("processing");
    await api(`/api/update/${token}`, { json: {} });
    await new Promise((r) => setTimeout(r, 600));
    setData((d) => (d ? { ...d, status: "recovered" } : d));
    setStage("done");
  }

  return (
    <Shell brand={b}>
      {paid ? (
        <div className="animate-fade-up text-center">
          <CheckCircle2 className="mx-auto size-14" style={{ color: b.primary }} />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">You&apos;re all set, {data.customer}!</h1>
          <p className="mt-2 text-sm text-muted">
            We collected {money(data.amount, data.currency, { cents: true })} for your {data.plan.split(" ·")[0]} plan. A receipt is on its way.
          </p>
        </div>
      ) : stage === "intro" ? (
        <div className="animate-fade-up">
          <h1 className="text-2xl font-semibold tracking-tight">Hi {data.customer}, let&apos;s fix your payment</h1>
          <p className="mt-2 text-sm text-muted">
            {sca ? "Your bank needs you to confirm" : "We couldn't process"} your {data.plan.split(" ·")[0]} payment of <b className="text-ink">{money(data.amount, data.currency, { cents: true })}</b>.
          </p>
          <div className="mt-6 flex items-center justify-between rounded-xl border border-line bg-paper px-4 py-3">
            <CardBrand brand={data.card.brand} last4={data.card.last4} />
            <span className="text-xs text-ember">{sca ? "Authentication needed" : "Declined"}</span>
          </div>
          <button onClick={() => setStage("portal")} className="mt-6 h-11 w-full cursor-pointer rounded-lg text-[15px] font-semibold text-white transition hover:opacity-90" style={{ background: b.primary }}>
            {sca ? "Confirm payment" : "Update payment method"}
          </button>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-faint">
            <Lock className="size-3" /> Securely handled by Stripe. {b.brandName} never sees your card number.
          </p>
        </div>
      ) : (
        <div className="animate-fade-up">
          <div className="mb-4 rounded-lg border border-dashed border-amber/40 bg-amber-soft px-3 py-2 text-[11px] text-[#8a5a0c]">
            Local demo: this panel stands in for the provider-hosted Stripe Billing Portal. No real card details are collected.
          </div>
          <div className="rounded-xl border border-line p-5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#635bff]">
              <ShieldCheck className="size-4" /> stripe · billing portal (simulated)
            </div>
            <div className="mt-4 text-sm">{sca ? "Approve this payment in your banking app." : "Add a new payment method"}</div>
            <div className="mt-3 flex items-center justify-between rounded-lg border border-line bg-paper px-3 py-2.5 text-sm">
              <CardBrand brand="visa" last4="4242" />
              <span className="text-[11px] text-faint">Stripe test card</span>
            </div>
            <Button className="mt-4 w-full" size="lg" loading={stage === "processing"} onClick={complete} style={{ background: "#635bff" }}>
              {sca ? "Approve & pay" : `Save & pay ${money(data.amount, data.currency, { cents: true })}`}
            </Button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children, brand }: { children: React.ReactNode; brand?: Settings["branding"] }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-paper px-4 py-10">
      {brand && (
        <div className="mb-6 flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg text-sm font-bold" style={{ background: brand.primary, color: brand.accent }}>
            {brand.brandName[0]}
          </span>
          <span className="text-[15px] font-semibold">{brand.brandName}</span>
        </div>
      )}
      <div className="w-full max-w-[420px] rounded-2xl border border-line bg-surface p-7 shadow-pop">{children}</div>
      <p className="mt-6 text-[11px] text-faint">
        Questions? {brand?.supportEmail ?? "support"} · Powered by <span className="font-display text-xs">RetryHawk</span>
      </p>
    </div>
  );
}
