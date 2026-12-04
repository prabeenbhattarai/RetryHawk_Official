"use client";

import { useApi, useOnChange } from "@/lib/client";
import { cn } from "@/lib/cn";

type Status = { signedIn: boolean; database: boolean; connected: boolean; dryRun: boolean; keyMode: "test" | "live" | null };

/** This company's billing connection, and whether retries really charge. */
export function LiveStatus() {
  const { data, reload } = useApi<Status>("/api/live/status");
  useOnChange(reload);
  if (!data) return null;
  const [label, tone, title] = !data.database
    ? ["Database offline", "bg-ember-soft text-[#9b2c1b]", "The app can't reach its database."]
    : !data.connected
      ? ["Not connected", "bg-amber-soft text-[#8a5a0c]", "Connect Stripe to start recovering failed payments."]
      : data.dryRun
        ? ["Dry run", "bg-amber-soft text-[#8a5a0c]", "Decisions, reviews and messages work, but nothing is charged or changed in Stripe."]
        : data.keyMode === "live"
          ? ["Stripe · live", "bg-mint text-forest", "Connected to Stripe in live mode: retries charge real cards."]
          : ["Stripe · test mode", "bg-mint text-forest", "Connected to Stripe in test mode: only test data, no real money."];
  return (
    <span title={title} className={cn("hidden shrink-0 rounded-full px-2 py-1 text-[10px] font-bold whitespace-nowrap sm:inline-block", tone)}>
      {label}
    </span>
  );
}
