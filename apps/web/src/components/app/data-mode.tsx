"use client";

import { Database, FlaskConical } from "lucide-react";
import { useApi } from "@/lib/client";
import { cn } from "@/lib/cn";

type Status = { signedIn: boolean; live: boolean; database: boolean; dryRun: boolean; stripeKey: boolean; email: string };

function setMode(mode: "demo" | "live", signedIn: boolean) {
  if (mode === "live" && !signedIn) {
    window.location.href = "/login?next=/dashboard";
    return;
  }
  document.cookie = `rh-data=${mode}; path=/; max-age=31536000; samesite=lax`;
  window.location.reload();
}

/** Demo data (in memory) or live data (Postgres + Stripe test mode). Saved per browser. */
export function DataModeToggle() {
  const { data } = useApi<Status>("/api/live/status");
  const live = !!data?.live;
  return (
    <div className="flex shrink-0 items-center gap-2">
      <div role="radiogroup" aria-label="Data source" className="inline-flex items-center rounded-full border border-line bg-paper-2/70 p-0.5 text-[11px] font-semibold">
        {(["demo", "live"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={(m === "live") === live}
            onClick={() => (m === "live") !== live && setMode(m, !!data?.signedIn)}
            className={cn("inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 transition [&_svg]:size-3", (m === "live") === live ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink")}
          >
            {m === "demo" ? <FlaskConical /> : <Database />}
            {m === "demo" ? "Demo" : "Live"}
          </button>
        ))}
      </div>
      {live && data && !data.signedIn && (
        <a href="/login?next=/dashboard" className="rounded-full bg-amber-soft px-2 py-1 text-[10px] font-bold whitespace-nowrap text-[#8a5a0c]">
          Sign in for live data
        </a>
      )}
      {live && data?.signedIn && (
        <span
          title={data.dryRun ? "No STRIPE_SECRET_KEY: decisions, reviews and messages work, but nothing is charged or changed in Stripe." : "Stripe test key set: retries call Stripe test mode."}
          className={cn("hidden rounded-full px-2 py-1 text-[10px] font-bold whitespace-nowrap lg:inline-block", !data.database ? "bg-ember-soft text-[#9b2c1b]" : data.dryRun ? "bg-amber-soft text-[#8a5a0c]" : "bg-mint text-forest")}
        >
          {!data.database ? "Database offline" : data.dryRun ? "Dry run" : "Stripe test mode"}
        </span>
      )}
    </div>
  );
}
