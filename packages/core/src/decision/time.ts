// Timezone and payday helpers. Pure functions, no dependencies, safe to run
// on the server, in workers and in tests.

const DAY = 86_400_000;

export interface LocalParts {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  min: number;
  weekday: number; // 0 Sunday .. 6 Saturday
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock parts of `date` in timezone `tz`. Falls back to UTC for unknown zones. */
export function localParts(date: Date, tz: string): LocalParts {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" });
  } catch {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" });
  }
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return { y: +parts.year, m: +parts.month, d: +parts.day, h: +parts.hour % 24, min: +parts.minute, weekday: WEEKDAYS[parts.weekday] ?? 0 };
}

/** UTC instant for a wall-clock time in `tz` (handles DST by iterating on the offset). */
export function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  let guess = Date.UTC(y, m - 1, d, h, min);
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), tz);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    const want = Date.UTC(y, m - 1, d, h, min);
    const diff = want - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

export function isQuietHour(date: Date, tz: string, start: number, end: number) {
  const { h } = localParts(date, tz);
  return start > end ? h >= start || h < end : h >= start && h < end;
}

/** First moment at or after `date` that is outside quiet hours, snapped to `end`:00 local. */
export function nextAllowedTime(date: Date, tz: string, start: number, end: number): Date {
  if (!isQuietHour(date, tz, start, end)) return date;
  const p = localParts(date, tz);
  // Quiet window that wraps midnight: if we're in the evening part, move to tomorrow.
  const tomorrow = start > end && p.h >= start;
  const base = tomorrow ? localParts(new Date(date.getTime() + DAY), tz) : p;
  return zonedToUtc(base.y, base.m, base.d, end, 0, tz);
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function lastBusinessDay(y: number, m: number) {
  let d = daysInMonth(y, m);
  while ([0, 6].includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) d--;
  return d;
}

function nthBusinessDay(y: number, m: number, n: number) {
  let count = 0;
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    if (![0, 6].includes(new Date(Date.UTC(y, m - 1, d)).getUTCDay())) count++;
    if (count === n) return d;
  }
  return n;
}

const bump = (day: number, target: number, width = 1.6) => Math.exp(-Math.pow(day - target, 2) / (2 * width * width));

/**
 * How likely money has just landed in the customer's account on this local
 * date (0 to 1), based on common payday patterns per country.
 */
export function paydayScore(y: number, m: number, d: number, country: string): number {
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const last = lastBusinessDay(y, m);
  const dim = daysInMonth(y, m);
  const near = (t: number, w?: number) => bump(d, t, w);
  let s: number;
  switch (country) {
    case "AU":
    case "NZ":
      // Fortnightly pay, usually Thursday, plus monthly salaries
      s = Math.max(wd === 4 ? 0.75 : wd === 5 ? 0.55 : 0, near(15) * 0.6, near(last) * 0.7);
      break;
    case "GB":
    case "IE":
      s = Math.max(near(last, 1.2), near(25, 1.5) * 0.7, near(28, 1.5) * 0.7);
      break;
    case "DE":
    case "FR":
    case "NL":
    case "ES":
    case "IT":
      s = Math.max(near(last, 1.2), near(1, 1.2) * 0.85);
      break;
    case "IN":
      s = d <= 7 ? 0.95 - (d - 1) * 0.05 : near(dim + 1, 1.5) * 0.6;
      break;
    case "BR":
      s = Math.max(near(nthBusinessDay(y, m, 5), 1.3), near(20, 1.3) * 0.75);
      break;
    case "US":
    case "CA":
    default:
      s = Math.max(near(1), near(15), near(last), wd === 5 ? 0.6 : 0);
  }
  if (wd === 0 || wd === 6) s *= 0.7; // weekend: banks settle Monday
  return Math.round(s * 100) / 100;
}

/**
 * Best local 9am (default) within the next `windowDays` for a retry.
 * Picks the highest payday score; ties go to the earliest date.
 */
export function bestRetryTime(
  from: Date,
  tz: string,
  country: string,
  windowDays = 4,
  hour = 9,
  score: (y: number, m: number, d: number) => number = (y, m, d) => paydayScore(y, m, d, country),
): { at: Date; score: number } {
  let best: { at: Date; score: number } | null = null;
  for (let i = 0; i <= windowDays; i++) {
    const p = localParts(new Date(from.getTime() + i * DAY), tz);
    const at = zonedToUtc(p.y, p.m, p.d, hour, 0, tz);
    if (at.getTime() < from.getTime()) continue;
    const s = score(p.y, p.m, p.d);
    if (!best || s > best.score + 0.05) best = { at, score: s };
  }
  return best ?? { at: from, score: 0 };
}
