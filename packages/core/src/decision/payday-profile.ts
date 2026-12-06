// Per-customer payday learning. Pure functions: no I/O.
//
// Country patterns are a guess about "most people". A customer's own payment history
// says when *their* money arrives:
//   - a payment that went through on a retry or was paid by hand shows money arrived
//     that day (strong evidence),
//   - a payment that worked first time only shows money was there on the billing day
//     (weak evidence: the billing date was chosen by the merchant, not the customer),
//   - an "insufficient funds" failure says money was NOT there that day (counts against it).
// The more evidence, the more the personal pattern outweighs the country one.

import { localParts, paydayScore } from "./time";

export type MoneyEventKind = "paid_after_retry" | "paid_manually" | "paid_first_try" | "failed_no_funds";
export interface MoneyEvent {
  at: Date;
  kind: MoneyEventKind;
}

export interface PaydayProfile {
  v: 1;
  /** Index 0..30 = day of month 1..31, smoothed, 0..1 (1 = their strongest money-in day). */
  days: number[];
  /** Index 0..6 = Sunday..Saturday, 0..1. */
  weekdays: number[];
  /** How concentrated their weekdays are (0..1). High for weekly or fortnightly earners. */
  weekdayFocus: number;
  strong: number;
  weak: number;
  negative: number;
  /** How much the personal pattern counts against the country one (0..0.85). */
  weight: number;
  updatedAt: string;
}

const WEIGHT: Record<MoneyEventKind, number> = { paid_after_retry: 3, paid_manually: 3, paid_first_try: 1, failed_no_funds: -1.5 };
const MAX_WEIGHT = 0.85;

/** Circular distance between two days of the month (month end sits next to the 1st). */
function dayGap(a: number, b: number) {
  const d = Math.abs(a - b);
  return Math.min(d, 31 - d);
}

function smooth(raw: number[], width: number, circularLen: number, gap: (a: number, b: number) => number) {
  return raw.map((_, i) => raw.reduce((acc, v, j) => acc + v * Math.exp(-Math.pow(gap(i, j), 2) / (2 * width * width)), 0)).map((v) => Math.max(0, v)).slice(0, circularLen);
}

function normalise(xs: number[]) {
  const max = Math.max(...xs);
  return max > 0 ? xs.map((x) => Math.round((x / max) * 100) / 100) : xs.map(() => 0);
}

/** Learn a profile from a customer's payment history, read in their own time zone. */
export function buildPaydayProfile(events: MoneyEvent[], tz: string, now = new Date()): PaydayProfile | null {
  const rawDays = new Array<number>(31).fill(0);
  const rawWeekdays = new Array<number>(7).fill(0);
  let strong = 0;
  let weak = 0;
  let negative = 0;
  for (const e of events) {
    const p = localParts(e.at, tz);
    const w = WEIGHT[e.kind];
    rawDays[p.d - 1] += w;
    rawWeekdays[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()] += w;
    if (e.kind === "paid_after_retry" || e.kind === "paid_manually") strong++;
    else if (e.kind === "paid_first_try") weak++;
    else negative++;
  }
  // Need at least two positive signals before claiming a pattern.
  if (strong + weak < 2) return null;

  const days = normalise(smooth(rawDays.map((v) => Math.max(v, -1)), 1.5, 31, dayGap));
  const wk = rawWeekdays.map((v) => Math.max(0, v));
  const total = wk.reduce((a, b) => a + b, 0);
  const weekdayFocus = total > 0 ? Math.round((Math.max(...wk) / total) * 100) / 100 : 0;
  const weekdays = normalise(wk);
  const weight = Math.min(MAX_WEIGHT, Math.round((strong * 0.25 + weak * 0.08) * 100) / 100);
  return { v: 1, days, weekdays, weekdayFocus, strong, weak, negative, weight, updatedAt: now.toISOString() };
}

/** How likely money has just landed on this local date, from the customer's own history (0..1). */
export function personalPaydayScore(profile: PaydayProfile, y: number, m: number, d: number) {
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const byDay = profile.days[d - 1] ?? 0;
  // Weekday patterns only count when they're clearly concentrated (weekly or fortnightly pay).
  const byWeekday = profile.weekdayFocus >= 0.5 ? (profile.weekdays[wd] ?? 0) * profile.weekdayFocus : 0;
  let s = Math.max(byDay, byWeekday);
  if (wd === 0 || wd === 6) s *= 0.85; // weekend: banks settle Monday
  return Math.round(s * 100) / 100;
}

/** Country pattern blended with the customer's own, weighted by how much history there is. */
export function blendedPaydayScore(y: number, m: number, d: number, country: string, profile?: PaydayProfile | null) {
  const base = paydayScore(y, m, d, country);
  if (!profile || profile.weight < 0.15) return { score: base, personal: false };
  const s = profile.weight * personalPaydayScore(profile, y, m, d) + (1 - profile.weight) * base;
  return { score: Math.round(s * 100) / 100, personal: profile.weight >= 0.5 };
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const WEEKDAY = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "usually has money around the 10th", "usually on Fridays" */
export function describePaydayProfile(profile: PaydayProfile) {
  if (profile.weekdayFocus >= 0.6) return `usually has money on ${WEEKDAY[profile.weekdays.indexOf(1)]}`;
  const top = profile.days.indexOf(1) + 1;
  return top >= 28 ? "usually has money around the end of the month" : `usually has money around the ${ordinal(top)}`;
}
