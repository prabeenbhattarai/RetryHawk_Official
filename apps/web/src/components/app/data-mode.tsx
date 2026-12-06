"use client";

import { cn } from "@/lib/cn";
import { useRecoveryMode } from "./recovery-mode";

/** This company's mode at a glance: not connected, practising, or recovering. */
export function LiveStatus() {
  const { data } = useRecoveryMode();
  if (!data) return null;
  const [label, tone, title] = !data.connected
    ? ["Not connected", "bg-amber-soft text-[#8a5a0c]", "Connect Stripe to start recovering failed payments."]
    : data.practice
      ? ["Practice mode", "bg-amber-soft text-[#8a5a0c]", "Dry run: steps are planned but nothing runs. Start recovery from the banner or Live activity."]
      : data.serverReason
        ? ["Dry run (server)", "bg-amber-soft text-[#8a5a0c]", data.serverReason]
        : data.keyMode === "live"
          ? ["Recovering · live", "bg-mint text-forest", "Retries charge real cards and reminders reach customers."]
          : ["Recovering · test mode", "bg-mint text-forest", "Stripe test mode: test data only, no real money."];
  return (
    <span title={title} className={cn("hidden shrink-0 rounded-full px-2 py-1 text-[10px] font-bold whitespace-nowrap sm:inline-block", tone)}>
      {label}
    </span>
  );
}
