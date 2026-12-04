"use client";

import { useApi } from "@/lib/client";
import { cn } from "@/lib/cn";

type Status = { signedIn: boolean; database: boolean; dryRun: boolean; stripeKey: boolean; email: string };

/** Shows whether retries really charge (Stripe key set) or run dry. */
export function LiveStatus() {
  const { data } = useApi<Status>("/api/live/status");
  if (!data) return null;
  return (
    <span
      title={data.dryRun ? "No STRIPE_SECRET_KEY: decisions, reviews and messages work, but nothing is charged or changed in Stripe." : "Stripe key set: retries call Stripe."}
      className={cn("hidden shrink-0 rounded-full px-2 py-1 text-[10px] font-bold whitespace-nowrap sm:inline-block", !data.database ? "bg-ember-soft text-[#9b2c1b]" : data.dryRun ? "bg-amber-soft text-[#8a5a0c]" : "bg-mint text-forest")}
    >
      {!data.database ? "Database offline" : data.dryRun ? "Dry run" : "Stripe connected"}
    </span>
  );
}
