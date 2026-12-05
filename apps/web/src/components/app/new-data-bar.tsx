"use client";

import { RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { api, reloadAllData } from "@/lib/client";

// Notices new Stripe activity (webhooks set the company's changedAt) and asks before
// reloading, so numbers never shift under someone while they're reading them.

const EVERY_MS = 30_000;

export function NewDataBar() {
  const baseline = useRef<string | null | undefined>(undefined); // what this page has loaded
  const [pending, setPending] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null); // "Not now" hides this change only
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    try {
      const r = await api<{ changedAt: string | null }>("/api/live/changes");
      if (baseline.current === undefined) baseline.current = r.changedAt;
      else if (r.changedAt && r.changedAt !== baseline.current) setPending(r.changedAt);
    } catch {
      // Signed out or offline: try again on the next tick.
    }
  }, []);

  useEffect(() => {
    check();
    const t = window.setInterval(() => document.visibilityState === "visible" && check(), EVERY_MS);
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [check]);

  async function reload() {
    setBusy(true);
    try {
      // Recompute the Stripe numbers first so every widget reads fresh data.
      await api("/api/stripe/overview?refresh=1").catch(() => null);
      baseline.current = pending;
      setPending(null);
      reloadAllData();
    } finally {
      setBusy(false);
    }
  }

  if (!pending || pending === dismissed) return null;
  return (
    <div role="status" className="mb-5 flex animate-fade-up flex-wrap items-center gap-3 rounded-2xl border border-iris/25 bg-iris-soft px-4 py-3 text-[13px] text-ink">
      <span className="relative flex size-2.5 shrink-0">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-iris opacity-60" />
        <span className="relative inline-flex size-2.5 rounded-full bg-iris" />
      </span>
      <span className="min-w-0 flex-1">
        <b>New activity in Stripe</b> since you opened this page: subscriptions, payments or refunds changed.
      </span>
      <Button size="sm" loading={busy} onClick={reload} icon={<RefreshCw className="size-3.5" />}>
        Reload data
      </Button>
      <button type="button" aria-label="Not now" onClick={() => setDismissed(pending)} className="grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-ink/5 hover:text-ink">
        <X className="size-4" />
      </button>
    </div>
  );
}
