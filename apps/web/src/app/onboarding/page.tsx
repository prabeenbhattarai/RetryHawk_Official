"use client";

import { ArrowLeft, ArrowRight, Check, Loader2, Lock, PartyPopper, Rocket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DnsTable } from "@/components/app/dns-table";
import { ErrorNote } from "@/components/app/email-notice";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/theme";
import { STEP_COLOR, STEP_ICON } from "@/components/app/timeline";
import { Badge, Button, Card, Field, Input, ProviderMark, cn } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { openStripeConnect } from "@/lib/stripe-connect";
import { usd } from "@/lib/format";
import type { Sequence, Settings } from "@/lib/types";

type StripeStatus = {
  signedIn: boolean;
  configured: boolean;
  connection: { account: string; livemode: boolean; connectedAt: string; providerRetriesEnabled: boolean } | null;
  imported?: { invoices: number; amount: number; active: number; customers: number };
};

const STEPS = [
  { t: "Connect billing", d: "Link your payment provider" },
  { t: "Import history", d: "Find what's recoverable" },
  { t: "Recovery strategy", d: "Retries & sequence" },
  { t: "Sending domain", d: "Emails from your brand" },
  { t: "Go live", d: "Start recovering" },
];

const PROVIDERS = [
  { id: "stripe", name: "Stripe", color: "#635bff", note: "OAuth · recommended" },
  { id: "paddle", name: "Paddle", color: "#ffdd35", note: "API key · messaging mode" },
  { id: "chargebee", name: "Chargebee", color: "#ff7846", note: "API key" },
  { id: "recurly", name: "Recurly", color: "#6b3fa0", note: "API key" },
  { id: "braintree", name: "Braintree", color: "#1f1f1f", note: "API key" },
  { id: "lemonsqueezy", name: "Lemon Squeezy", color: "#ffc233", note: "API key" },
];

export default function Onboarding() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [provider, setProvider] = useState("stripe");
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState<{ account: string; providerRetriesEnabled: boolean } | null>(null);
  const [progress, setProgress] = useState(0);
  const [imported, setImported] = useState<{ invoices: number; amount: number; active: number; customers: number } | null>(null);
  const [mode, setMode] = useState<"own" | "messaging_only">("own");
  const [seqId, setSeqId] = useState("seq_default");
  const [domain, setDomain] = useState("billing.northwind.io");
  const [dns, setDns] = useState<Settings["sendingDomain"] | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [live, setLive] = useState(false);
  const { data: sequences } = useApi<Sequence[]>("/api/sequences");
  const { data: stripeStatus, reload: reloadStripe } = useApi<StripeStatus>("/api/stripe/connect/status");
  const [connectError, setConnectError] = useState<string | null>(null);
  const realStripe = provider === "stripe" && !!stripeStatus?.signedIn && !!stripeStatus.configured;
  const liveConnection = realStripe ? stripeStatus?.connection : null;
  const shownConnection = connected ?? (liveConnection ? { account: liveConnection.account, providerRetriesEnabled: liveConnection.providerRetriesEnabled } : null);

  // Coming back from Stripe: /onboarding?stripe=connected&account=acct_..&imported=N, or ?stripe_error=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("stripe_error")) setConnectError(q.get("stripe_error"));
    if (q.get("stripe") || q.get("stripe_error")) window.history.replaceState(null, "", "/onboarding");
  }, []);

  // Import animation
  useEffect(() => {
    if (step !== 1 || imported) return;
    if (liveConnection && stripeStatus?.imported) {
      setProgress(100);
      setImported(stripeStatus.imported);
      return;
    }
    let p = 0;
    const t = setInterval(() => {
      p += 4 + Math.random() * 9;
      setProgress(Math.min(100, p));
      if (p >= 100) {
        clearInterval(t);
        api<typeof imported>("/api/onboarding", { json: { step: "import" } }).then(setImported);
      }
    }, 140);
    return () => clearInterval(t);
  }, [step, imported, liveConnection, stripeStatus]);

  async function connect() {
    setConnectError(null);
    if (realStripe) {
      setConnecting(true);
      openStripeConnect({
        onResult: (r) => {
          setConnecting(false);
          if (!r.ok) setConnectError(r.error);
          reloadStripe();
        },
        onClosed: () => {
          setConnecting(false);
          reloadStripe();
        },
      });
      return;
    }
    setConnecting(true);
    const r = await api<{ account: string; providerRetriesEnabled: boolean }>("/api/onboarding", { json: { step: "connect", provider } });
    setConnected(r);
    setConnecting(false);
  }

  async function next() {
    if (step === 2) await api("/api/onboarding", { json: { step: "sequence", sequenceId: seqId, mode } });
    if (step === 3 && !dns) {
      const r = await api<Settings["sendingDomain"]>("/api/onboarding", { json: { step: "domain", domain } });
      setDns(r);
      return;
    }
    setStep((s) => s + 1);
  }

  async function disconnect() {
    try {
      await api("/api/stripe/connect/disconnect", { json: {} });
      setConnected(null);
      setImported(null);
      reloadStripe();
    } catch (e) {
      setConnectError((e as Error).message);
    }
  }

  const canNext = [!!shownConnection, !!imported, true, dns?.status === "verified", false][step];
  const recoverable = imported ? (imported.amount / 100) * 0.62 : 0;

  return (
    <div className="grid min-h-screen lg:grid-cols-[340px_1fr]">
      <aside className="dots-dark hidden flex-col bg-night p-8 text-white lg:flex">
        <Logo dark />
        <ol className="mt-14 space-y-1">
          {STEPS.map((s, i) => (
            <li key={s.t} className="relative flex gap-4 pb-7">
              {i < STEPS.length - 1 && <span className={cn("absolute top-8 bottom-0 left-[15px] w-px", i < step ? "bg-revive" : "bg-white/15")} />}
              <span className={cn("relative z-10 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold transition", i < step ? "bg-revive text-ink" : i === step ? "bg-white text-ink" : "border border-white/20 text-white/40")}>
                {i < step ? <Check className="size-4" /> : i + 1}
              </span>
              <div className="pt-1">
                <div className={cn("text-[13px] font-medium", i > step && "text-white/40")}>{s.t}</div>
                <div className="text-xs text-white/40">{s.d}</div>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-auto rounded-2xl border border-white/10 bg-white/[.04] p-4 text-xs text-white/60">
          <Lock className="mb-2 size-4 text-revive" />
          RetryHawk never sees card numbers. Customers update cards on your provider&apos;s hosted page.
        </div>
      </aside>

      <main className="flex flex-col px-6 py-10 sm:px-14">
        <div className="mb-10 flex items-center justify-between">
          <span className="text-xs text-muted">
            Step {step + 1} of {STEPS.length}
          </span>
          <div className="flex items-center gap-4">
            <ThemeToggle />
            <Link href="/dashboard" className="text-xs text-muted hover:text-ink">
              Skip setup →
            </Link>
          </div>
        </div>
        <div className="mx-auto w-full max-w-[640px] flex-1 animate-fade-up" key={step}>
          {step === 0 && (
            <>
              <H title="Connect your billing provider" sub="We read failed invoices and retry them through your provider's API, with the permissions you grant." />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setProvider(p.id);
                      setConnected(null);
                    }}
                    className={cn("cursor-pointer rounded-2xl border bg-surface p-4 text-left transition", provider === p.id ? "border-ink ring-4 ring-revive/40" : "border-line hover:border-line-2")}
                  >
                    <ProviderMark name={p.name} color={p.color} />
                    <div className="mt-3 text-[13px] font-semibold">{p.name}</div>
                    <div className="text-[11px] text-muted">{p.note}</div>
                  </button>
                ))}
              </div>
              <Card className="mt-6 p-5">
                {shownConnection ? (
                  <div className="flex items-start gap-3">
                    <span className="grid size-9 place-items-center rounded-full bg-mint text-forest">
                      <Check className="size-4" />
                    </span>
                    <div>
                      <div className="text-[13px] font-semibold">Connected to {PROVIDERS.find((p) => p.id === provider)?.name}</div>
                      <div className="font-mono text-[11px] text-muted">
                        {shownConnection.account}
                        {liveConnection && <> · {liveConnection.livemode ? "live mode" : "test mode"} · {stripeStatus?.imported?.invoices ?? 0} failed invoices imported</>}
                      </div>
                      {liveConnection && (
                        <button onClick={disconnect} className="mt-1 cursor-pointer text-[11px] text-muted underline hover:text-ink">
                          Disconnect
                        </button>
                      )}
                      {shownConnection.providerRetriesEnabled && (
                        <div className="mt-2 rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#8a5a0c]">
                          Heads up: Stripe Smart Retries is on. We&apos;ll help you choose who owns retries in step 3 to avoid double attempts.
                        </div>
                      )}
                    </div>
                  </div>
                ) : connecting ? (
                  <div className="flex items-center gap-3 text-[13px] text-muted">
                    <Loader2 className="size-4 animate-spin" /> Redirecting to {provider === "stripe" ? "connect.stripe.com" : provider} to authorize{realStripe ? "" : " (simulated)"}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-4">
                    <div className="text-xs text-muted">
                      Read invoices &amp; customers · retry payments · create billing-portal sessions
                      {provider === "stripe" && stripeStatus && !realStripe && (
                        <div className="mt-1 text-faint">{stripeStatus.signedIn ? "Stripe Connect isn't configured on this server, so this is a simulation." : "Demo mode: sign in to connect a real Stripe account."}</div>
                      )}
                    </div>
                    <Button onClick={connect}>Connect {PROVIDERS.find((p) => p.id === provider)?.name}</Button>
                  </div>
                )}
              </Card>
              {connectError && (
                <div className="mt-3">
                  <ErrorNote message={connectError} />
                </div>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <H title="Importing the last 90 days" sub="We're scanning failed invoices so you can see what's recoverable right now." />
              <Card className="p-6">
                <div className="mb-2 flex justify-between text-xs">
                  <span className="text-muted">{imported ? "Import complete" : "Scanning invoices…"}</span>
                  <span className="num font-medium">{Math.round(progress)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-paper-2">
                  <div className="h-full rounded-full bg-forest transition-all" style={{ width: `${progress}%` }} />
                </div>
                {imported && (
                  <div className="mt-6 grid grid-cols-3 gap-3 animate-fade-up">
                    <Big label="Failed invoices" value={String(imported.invoices)} />
                    <Big label="Failed volume" value={usd(imported.amount / 100)} />
                    <Big label="Still recoverable" value={String(imported.active)} />
                  </div>
                )}
              </Card>
              {imported && (
                <div className="mt-4 rounded-2xl bg-night p-5 text-white animate-fade-up">
                  <div className="text-xs text-white/60">Estimated recovery with RetryHawk</div>
                  <div className="font-display text-[44px] leading-none text-revive">{usd(recoverable)}</div>
                  <div className="mt-1 text-xs text-white/50">Based on your decline mix and a 62% benchmark recovery rate.</div>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <H title="Choose your recovery strategy" sub="You can fine-tune every step later in the sequence editor." />
              <div className="mb-6 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["own", "RetryHawk owns retries", "Recommended. We'll ask you to switch off Stripe Smart Retries."],
                    ["messaging_only", "Messaging only", "Keep provider retries; we send reminders & pre-dunning."],
                  ] as const
                ).map(([v, t, d]) => (
                  <button key={v} onClick={() => setMode(v)} className={cn("cursor-pointer rounded-2xl border p-4 text-left transition", mode === v ? "border-ink bg-night text-white" : "border-line bg-surface hover:border-line-2")}>
                    <div className="flex items-center justify-between text-[13px] font-semibold">
                      {t} {mode === v && <Check className="size-4 text-revive" />}
                    </div>
                    <p className={cn("mt-1 text-xs", mode === v ? "text-white/60" : "text-muted")}>{d}</p>
                  </button>
                ))}
              </div>
              <div className="mb-2 text-xs font-medium">Default sequence</div>
              <div className="space-y-2">
                {sequences
                  ?.filter((s) => !s.minAmount)
                  .map((s) => (
                    <button key={s.id} onClick={() => setSeqId(s.id)} className={cn("flex w-full cursor-pointer items-center gap-4 rounded-2xl border bg-surface p-4 text-left transition", seqId === s.id ? "border-ink ring-4 ring-revive/40" : "border-line hover:border-line-2")}>
                      <div className="flex-1">
                        <div className="text-[13px] font-semibold">{s.name}</div>
                        <div className="text-xs text-muted">{s.description}</div>
                      </div>
                      <div className="flex -space-x-1">
                        {s.steps.slice(0, 7).map((st) => (
                          <span key={st.id} className={cn("grid size-6 place-items-center rounded-md ring-2 ring-surface [&_svg]:size-3", STEP_COLOR[st.type])}>
                            {STEP_ICON[st.type]}
                          </span>
                        ))}
                      </div>
                    </button>
                  ))}
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <H title="Send from your own domain" sub="Reminder emails come from your brand, which roughly doubles open rates and keeps them out of spam." />
              <div className="flex gap-2">
                <Field label="Sending subdomain" className="flex-1">
                  <Input value={domain} onChange={(e) => { setDomain(e.target.value); setDns(null); }} className="font-mono text-xs" />
                </Field>
              </div>
              {dns && (
                <div className="mt-5 animate-fade-up space-y-3">
                  <p className="text-xs text-muted">Add these records at your DNS provider, then verify. (In this local demo, verification always succeeds.)</p>
                  <DnsTable records={dns.records} />
                  {dns.status !== "verified" && (
                    <Button
                      variant="secondary"
                      loading={verifying}
                      onClick={async () => {
                        setVerifying(true);
                        setDns(await api<Settings["sendingDomain"]>("/api/onboarding", { json: { step: "verify" } }));
                        setVerifying(false);
                      }}
                    >
                      Verify DNS records
                    </Button>
                  )}
                  {dns.status === "verified" && <Badge tone="green" dot>Domain verified</Badge>}
                </div>
              )}
            </>
          )}

          {step === 4 && (
            <>
              <H title={live ? "You're live!" : "Ready to go live"} sub={live ? "RetryHawk is now watching for failed payments." : "Here's what happens the moment you flip the switch."} />
              <Card className="divide-y divide-line">
                {[
                  `Connected to ${PROVIDERS.find((p) => p.id === provider)?.name}`,
                  imported ? `${imported.active} in-flight failed payments enrolled in recovery` : "History imported",
                  mode === "own" ? "RetryHawk owns retries, timed for paydays and local time" : "Messaging-only mode",
                  `Default sequence: ${sequences?.find((s) => s.id === seqId)?.name ?? "Smart recovery"}`,
                  `Emails sent from ${domain}`,
                ].map((t) => (
                  <div key={t} className="flex items-center gap-3 px-5 py-3 text-[13px]">
                    <span className="grid size-6 place-items-center rounded-full bg-mint text-forest">
                      <Check className="size-3.5" />
                    </span>
                    {t}
                  </div>
                ))}
              </Card>
              {live ? (
                <div className="mt-6 flex animate-fade-up items-center gap-4 rounded-2xl bg-revive p-5">
                  <PartyPopper className="size-8 text-forest" />
                  <div className="flex-1 text-[13px] text-ink">
                    <b>All set.</b> Your first recovery usually lands within 48 hours.
                  </div>
                  <Button onClick={() => router.push("/dashboard")}>Open dashboard</Button>
                </div>
              ) : (
                <Button
                  size="lg"
                  variant="revive"
                  className="mt-6 w-full"
                  icon={<Rocket className="size-4" />}
                  onClick={async () => {
                    await api("/api/onboarding", { json: { step: "live" } });
                    setLive(true);
                  }}
                >
                  Go live
                </Button>
              )}
            </>
          )}
        </div>

        {step < 4 && (
          <div className="mx-auto mt-10 flex w-full max-w-[640px] justify-between">
            <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)} icon={<ArrowLeft className="size-4" />}>
              Back
            </Button>
            <Button onClick={next} disabled={step === 3 ? !!dns && dns.status !== "verified" : !canNext}>
              {step === 3 && !dns ? "Generate DNS records" : "Continue"} <ArrowRight className="size-4" />
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}

const H = ({ title, sub }: { title: string; sub: string }) => (
  <div className="mb-7">
    <h1 className="font-display text-[40px] leading-[1.02] tracking-tight">{title}</h1>
    <p className="mt-2 text-sm text-muted">{sub}</p>
  </div>
);
const Big = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl bg-paper p-4">
    <div className="font-display text-3xl num">{value}</div>
    <div className="text-[11px] text-muted">{label}</div>
  </div>
);
