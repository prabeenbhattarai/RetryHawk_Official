"use client";

import { Activity, AlertTriangle, Check, FlaskConical, Pause, Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Modal, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, reloadAllData, useApi, useOnChange } from "@/lib/client";

// Practice mode (dry run) vs live recovery: the banner every new company sees after
// connecting, the confirmation before going live, and the small status badge.

export type RecoveryMode = {
  practice: boolean;
  effectiveDryRun: boolean;
  serverReason: string | null;
  liveSince: string | null;
  connected: boolean;
  canSwitch: boolean;
  emailReady: boolean;
  keyMode: "test" | "live" | null;
  planned: number;
  account: { id: string; name: string | null; livemode: boolean } | null;
  plan: string;
  planActive: boolean;
  credits: number;
};

export function useRecoveryMode() {
  const r = useApi<RecoveryMode>("/api/recovery-mode");
  useOnChange(r.reload);
  return r;
}

/** Top of every dashboard page while the company is practising. */
export function PracticeBanner() {
  const { data, setData } = useRecoveryMode();
  const [confirm, setConfirm] = useState(false);
  if (!data || !data.connected) return null;

  if (!data.practice && data.serverReason) {
    return (
      <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber/30 bg-amber-soft px-4 py-3 text-[13px] text-[#6b4708]">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <span>
          <b>Recovery is on, but this server is in dry run.</b> {data.serverReason} Nothing is charged and no customer is contacted until that changes.
        </span>
      </div>
    );
  }
  if (!data.practice && data.planActive && data.credits <= 0) {
    return (
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-ember/30 bg-ember-soft px-5 py-4 text-[13px] text-[#9b2c1b]">
        <AlertTriangle className="size-5 shrink-0" />
        <span className="min-w-[240px] flex-1">
          <b>Out of credits: recovery is paused.</b> Planned steps are waiting, nothing is lost. Add credits or move to a bigger plan to continue.
        </span>
        <Link href="/dashboard/billing">
          <Button size="sm">Add credits</Button>
        </Link>
      </div>
    );
  }
  if (!data.practice) return null;

  return (
    <>
      <div className="practice-banner dots-dark relative mb-5 overflow-hidden rounded-2xl bg-night text-white shadow-pop">
        <div className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full bg-revive/15 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-revive/15 text-revive">
            <FlaskConical className="size-5" />
          </span>
          <div className="min-w-[260px] flex-1 text-[13px] text-white/70">
            <div className="text-[15px] font-semibold text-white">
              You&apos;re in practice mode <span className="ml-1 rounded-full bg-revive/15 px-2 py-0.5 align-middle text-[10px] font-bold tracking-wide text-revive uppercase">Dry run</span>
            </div>
            RetryHawk has loaded your Stripe data and planned {data.planned ? <b className="text-white">{data.planned} recovery steps</b> : "recovery"}, but it isn&apos;t working yet: no cards are charged and no customers are contacted.{" "}
            {data.planActive ? "Start recovery when you're happy with the plan." : "Everything so far is free. Choose a plan to start recovering."}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link href="/dashboard/activity">
              <Button variant="dark" size="sm" icon={<Activity className="size-3.5" />}>
                See what it will do
              </Button>
            </Link>
            {!data.planActive ? (
              <Link href="/dashboard/billing">
                <Button variant="revive" size="sm" icon={<Play className="size-3.5" />}>
                  Choose a plan
                </Button>
              </Link>
            ) : data.canSwitch ? (
              <Button variant="revive" size="sm" icon={<Play className="size-3.5" />} onClick={() => setConfirm(true)}>
                Start recovering
              </Button>
            ) : (
              <span className="text-[12px] text-white/60">Ask the account owner to start recovery.</span>
            )}
          </div>
        </div>
      </div>
      <StartRecoveryModal open={confirm} onClose={() => setConfirm(false)} mode={data} onDone={setData} />
    </>
  );
}

export function StartRecoveryModal({ open, onClose, mode, onDone }: { open: boolean; onClose: () => void; mode: RecoveryMode; onDone: (m: RecoveryMode) => void }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const blocked = mode.serverReason;

  async function start() {
    setError(null);
    try {
      const m = await api<RecoveryMode>("/api/recovery-mode", { json: { live: true } });
      onDone(m);
      onClose();
      toast({ kind: "success", title: "Recovery started", body: "RetryHawk is now working on your failed payments. Follow it on Live activity." });
      reloadAllData();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const points: { ok: boolean; text: string }[] = [
    { ok: true, text: `Retries charge your customers' cards through Stripe on the planned schedule${mode.keyMode === "test" ? " (Stripe test mode: test cards only)" : ""}.` },
    mode.emailReady
      ? { ok: true, text: "Reminder emails go to your customers with a secure link to update their card." }
      : { ok: false, text: "Email isn't set up on this server yet (RESEND_API_KEY), so reminders will be logged, not delivered." },
    { ok: true, text: "Risky steps still wait for your approval in the Review queue." },
    { ok: true, text: "Steps that became due while practising are spread out from now, so nobody gets several messages at once." },
    { ok: true, text: "You can pause and go back to practice mode at any time." },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start recovering failed payments?"
      subtitle="From now on RetryHawk acts on your real Stripe account."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Not yet
          </Button>
          <Button onClick={start} disabled={!!blocked} icon={<Play className="size-3.5" />}>
            Start recovering
          </Button>
        </>
      }
    >
      <ul className="space-y-2.5">
        {points.map((p) => (
          <li key={p.text} className="flex gap-2.5 text-[13px] text-ink-2">
            <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full", p.ok ? "bg-mint text-forest" : "bg-amber-soft text-[#8a5a0c]")}>
              {p.ok ? <Check className="size-3" /> : <AlertTriangle className="size-3" />}
            </span>
            {p.text}
          </li>
        ))}
      </ul>
      {blocked && <p className="mt-4 rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#8a5a0c]">Can&apos;t start yet: {blocked}</p>}
      {error && <p className="mt-4 rounded-lg bg-ember-soft px-3 py-2 text-xs text-[#9b2c1b]">{error}</p>}
    </Modal>
  );
}

/** Owner control on the Live activity page. */
export function RecoveryModeControl() {
  const { data, setData } = useRecoveryMode();
  const [confirm, setConfirm] = useState(false);
  const toast = useToast();
  if (!data?.connected || !data.canSwitch) return null;
  if (data.practice && !data.planActive) {
    return (
      <Link href="/dashboard/billing">
        <Button size="sm" icon={<Play className="size-3.5" />}>
          Choose a plan to start
        </Button>
      </Link>
    );
  }
  if (data.practice) {
    return (
      <>
        <Button size="sm" icon={<Play className="size-3.5" />} onClick={() => setConfirm(true)}>
          Start recovering
        </Button>
        <StartRecoveryModal open={confirm} onClose={() => setConfirm(false)} mode={data} onDone={setData} />
      </>
    );
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={<Pause className="size-3.5" />}
      onClick={async () => {
        const m = await api<RecoveryMode>("/api/recovery-mode", { json: { live: false } });
        setData(m);
        toast({ kind: "success", title: "Recovery paused", body: "Back in practice mode. Nothing runs until you start again." });
        reloadAllData();
      }}
    >
      Pause recovery
    </Button>
  );
}
