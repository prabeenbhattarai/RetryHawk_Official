"use client";

import { ArrowRight, Check, Loader2, Lock, Plug } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorNote } from "@/components/app/email-notice";
import { Badge, Button, Card, ProviderMark, cn } from "@/components/ui";
import { useApi } from "@/lib/client";
import { openStripeConnect } from "@/lib/stripe-connect";

type ConnectStatus = { configured: boolean };

const OTHERS = [
  { name: "Paddle", color: "#ffdd35" },
  { name: "Chargebee", color: "#ff7846" },
  { name: "Recurly", color: "#6b3fa0" },
  { name: "Braintree", color: "#1f1f1f" },
];

const STEPS = [
  { t: "Connect your billing", d: "Approve read and retry access on Stripe. Card numbers never reach us." },
  { t: "We import the last 90 days", d: "Open invoices that already failed are picked up and planned straight away." },
  { t: "Review the plan, then go", d: "Check sequences, templates and who approves risky steps before anything is sent." },
];

/** Shown in place of every dashboard page until the company has a billing connection. */
export function SetupGate({ canConnect, userName, merchant }: { canConnect: boolean; userName: string; merchant: string }) {
  const { data } = useApi<ConnectStatus>("/api/stripe/connect/status");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);

  function connect() {
    setError(null);
    setWaiting(true);
    openStripeConnect({
      onResult: (r) => {
        if (r.ok) window.location.href = `/dashboard?stripe=connected&imported=${r.imported}`;
        else {
          setWaiting(false);
          setError(r.error);
        }
      },
      onClosed: () => {
        setWaiting(false);
        router.refresh();
      },
    });
  }

  // Back from Stripe with an error: /dashboard?stripe_error=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const e = q.get("stripe_error");
    if (e) {
      setError(e);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const ready = !!data?.configured;
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <div className="mx-auto max-w-[920px] animate-fade-up py-4">
      <div className="text-xs text-muted">Welcome, {userName.split(" ")[0]}</div>
      <h1 className="font-display mt-1 text-[40px] leading-[1.05] tracking-tight text-ink">Connect billing before we begin</h1>
      <p className="mt-2 max-w-xl text-[14px] text-muted">
        RetryHawk works on {merchant}&apos;s real failed payments, so the dashboard opens once your billing provider is connected.
      </p>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <Card className="p-6">
          <div className="flex items-start gap-4">
            <ProviderMark name="Stripe" color="#635bff" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold">Stripe</span>
                <Badge tone="green">Recommended</Badge>
              </div>
              <p className="mt-1 text-[13px] text-muted">Secure Stripe Connect. Read invoices and customers, retry payments, open the billing portal for card updates.</p>
            </div>
          </div>

          <div className="mt-6">
            {!canConnect ? (
              <p className="rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#8a5a0c]">Only an owner or admin can connect billing. Ask the person who registered {merchant} to connect Stripe.</p>
            ) : (
              <>
                <Button size="lg" className="w-full" disabled={!ready || waiting} type="button" onClick={connect}>
                  {waiting ? (
                    <>
                      <Loader2 className="size-4 animate-spin" /> Finish in the Stripe window
                    </>
                  ) : (
                    <>
                      Connect Stripe <ArrowRight className="size-4" />
                    </>
                  )}
                </Button>
                <p className="mt-2 text-[11px] text-faint">
                  {waiting ? "Log in to Stripe, choose the account to connect, then approve. This page updates on its own." : "A Stripe window opens. Log in, pick your account, approve. No keys or code needed."}
                </p>
                {data && !ready && (
                  <p className="mt-2 text-[11px] text-faint">Stripe Connect isn&apos;t configured on this server yet (STRIPE_CONNECT_CLIENT_ID and STRIPE_SECRET_KEY).</p>
                )}
              </>
            )}
            {error && (
              <div className="mt-3">
                <ErrorNote message={error} />
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-line pt-5">
            <div className="mb-3 text-[11px] font-bold tracking-[0.14em] text-faint uppercase">Other providers</div>
            <div className="grid grid-cols-2 gap-2">
              {OTHERS.map((p) => (
                <div key={p.name} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 opacity-70">
                  <ProviderMark name={p.name} color={p.color} />
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-medium">{p.name}</div>
                    <div className="text-[10px] text-faint">Coming soon</div>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[12px] text-muted">
              Billing on something else?{" "}
              <Link href="/contact" className="font-medium text-ink underline">
                Tell us
              </Link>{" "}
              and we&apos;ll let you know when it&apos;s ready.
            </p>
          </div>
        </Card>

        <div className="space-y-5">
          <Card className="p-6">
            <div className="mb-4 flex items-center gap-2 text-[13px] font-semibold">
              <Plug className="size-4 text-forest" /> What happens next
            </div>
            <ol className="space-y-4">
              {STEPS.map((s, i) => (
                <li key={s.t} className="flex gap-3">
                  <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold", i === 0 ? "bg-ink text-paper" : "border border-line-2 text-muted")}>{i + 1}</span>
                  <div>
                    <div className="text-[13px] font-medium">{s.t}</div>
                    <div className="text-[12px] text-muted">{s.d}</div>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
          <div className="flex gap-3 rounded-2xl bg-night p-5 text-[12px] text-white/70">
            <Lock className="size-4 shrink-0 text-revive" />
            <div>
              <div className="mb-1 font-medium text-white">You stay in control</div>
              Disconnect any time from Integrations or from Stripe. Nothing is charged until you approve the plan.
              <ul className="mt-2 space-y-1">
                {["No card numbers stored", "Every action in the audit log", "Risky steps wait for your review"].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <Check className="size-3 text-revive" /> {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {isDev && (
            <button
              type="button"
              onClick={() => {
                document.cookie = "rh-setup-skip=1; path=/; max-age=86400; samesite=lax";
                window.location.reload();
              }}
              className="w-full cursor-pointer text-center text-[11px] text-faint underline hover:text-ink"
            >
              Skip for now (development only)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
