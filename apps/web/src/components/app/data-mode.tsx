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
  const acct = data.account;
  return (
    <>
      {acct && (
        <span
          title={`Showing data for Stripe account ${acct.name ?? acct.id} (${acct.id}), ${acct.livemode ? "live" : "test"} mode`}
          className="hidden shrink-0 items-center gap-2 rounded-full border border-line bg-surface py-1 pr-2.5 pl-1 whitespace-nowrap shadow-card md:inline-flex"
        >
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[#635bff] text-[10px] font-bold text-white">S</span>
          <span className="max-w-[220px] truncate text-[12px] font-semibold text-ink">{acct.name ?? "Stripe account"}</span>
          {acct.id !== "self" && <span className="hidden font-mono text-[10px] text-faint xl:inline">…{acct.id.slice(-6)}</span>}
          <span className={cn("rounded-full px-1.5 text-[9px] font-bold uppercase", acct.livemode ? "bg-mint text-forest" : "bg-paper-2 text-muted")}>{acct.livemode ? "Live" : "Test"}</span>
        </span>
      )}
      <span title={title} className={cn("hidden shrink-0 rounded-full px-2 py-1 text-[10px] font-bold whitespace-nowrap sm:inline-block", tone)}>
        {label}
      </span>
    </>
  );
}
