import type Stripe from "stripe";
import { ZERO_DECIMAL, localParts } from "@retryhawk/core";
import { convertMinor } from "./stripe-metrics";

// The figures on Stripe's Home overview, rebuilt from the account's own payments:
//  - Gross volume: successful payments, before refunds, disputes and fees.
//  - Net volume: gross minus Stripe fees, refunds and disputes.
//  - Payments: succeeded (net of refunds), uncaptured, refunded, blocked (by Radar), failed.
//  - New customers: customers created.
// Amounts are in the account's currency. Where Stripe settled a payment, its exact
// settlement amount is used; otherwise the account's own recent exchange rates.

export interface ChargeLite {
  id: string;
  created: number;
  status: string; // succeeded | pending | failed
  captured: boolean;
  amount: number;
  amountCaptured: number;
  amountRefunded: number;
  currency: string;
  blocked: boolean;
  disputed: boolean;
  /** Settlement into the account's balance, when Stripe has made one. */
  settle: { amount: number; net: number; fee: number; currency: string } | null;
}

export function toChargeLite(c: Stripe.Charge): ChargeLite {
  const bt = typeof c.balance_transaction === "object" && c.balance_transaction ? c.balance_transaction : null;
  return {
    id: c.id,
    created: c.created,
    status: c.status,
    captured: c.captured,
    amount: c.amount,
    amountCaptured: c.amount_captured ?? (c.captured ? c.amount : 0),
    amountRefunded: c.amount_refunded ?? 0,
    currency: c.currency.toUpperCase(),
    blocked: c.outcome?.type === "blocked",
    disputed: !!c.disputed,
    settle: bt ? { amount: bt.amount, net: bt.net, fee: bt.fee, currency: bt.currency.toUpperCase() } : null,
  };
}

const unit = (currency: string) => (ZERO_DECIMAL.has(currency) ? 1 : 100);

/** Exchange rates into the account currency, from the newest settlement in each currency. */
export function settlementRates(charges: ChargeLite[], accountCurrency: string): Record<string, number> {
  const fx: Record<string, number> = {};
  for (const c of [...charges].sort((a, b) => b.created - a.created)) {
    if (!c.settle || c.currency === accountCurrency || fx[c.currency] || !c.amountCaptured || c.settle.currency !== accountCurrency) continue;
    fx[c.currency] = c.settle.amount / unit(accountCurrency) / (c.amountCaptured / unit(c.currency));
  }
  return fx;
}

export interface DayActivity {
  date: string;
  gross: number;
  net: number;
  fees: number;
  refunded: number;
  succeeded: number;
  uncaptured: number;
  blocked: number;
  failed: number;
  disputed: number;
  newCustomers: number;
}

const dayKey = (unix: number, tz: string) => {
  const p = localParts(new Date(unix * 1000), tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
};

/** One row per day (account time zone), oldest first, for the last `days` days. */
export function dailyActivity(charges: ChargeLite[], customersCreated: number[], opts: { currency: string; timeZone?: string; fx?: Record<string, number>; days?: number; nowMs?: number }): DayActivity[] {
  const tz = opts.timeZone || "UTC";
  const days = opts.days ?? 400;
  const now = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const rows = new Map<string, DayActivity>();
  const order: string[] = [];
  for (let k = days - 1; k >= 0; k--) {
    const key = dayKey(now - k * 86_400, tz);
    if (rows.has(key)) continue;
    rows.set(key, { date: key, gross: 0, net: 0, fees: 0, refunded: 0, succeeded: 0, uncaptured: 0, blocked: 0, failed: 0, disputed: 0, newCustomers: 0 });
    order.push(key);
  }
  const conv = (minor: number, currency: string) => convertMinor(minor, currency, opts.currency, opts.fx);

  for (const c of charges) {
    const r = rows.get(dayKey(c.created, tz));
    if (!r) continue;
    if (c.status === "failed") {
      if (c.blocked) r.blocked += conv(c.amount, c.currency);
      else r.failed += conv(c.amount, c.currency);
      continue;
    }
    if (c.status !== "succeeded") continue;
    if (!c.captured) {
      r.uncaptured += conv(c.amount, c.currency);
      continue;
    }
    // Exact settled amounts where Stripe has them; refunds at the same rate.
    const gross = c.settle && c.settle.currency === opts.currency ? c.settle.amount : conv(c.amountCaptured, c.currency);
    const ratio = c.amountCaptured ? gross / c.amountCaptured : 1;
    const refunded = Math.round(c.amountRefunded * ratio);
    const fee = c.settle && c.settle.currency === opts.currency ? c.settle.fee : 0;
    r.gross += gross;
    r.fees += fee;
    r.refunded += refunded;
    r.succeeded += gross - refunded;
    if (c.disputed) r.disputed += gross - refunded;
    r.net += gross - fee - refunded - (c.disputed ? gross - refunded : 0);
  }
  for (const t of customersCreated) {
    const r = rows.get(dayKey(t, tz));
    if (r) r.newCustomers++;
  }
  return order.map((k) => rows.get(k)!);
}
