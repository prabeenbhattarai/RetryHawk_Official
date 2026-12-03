import { localParts, zonedToUtc } from "./decision/time";

const DAY = 86_400_000;

/** Snap a date to the nearest common payday (1st, 15th, last day) within about 3 days. */
export function snapToPayday(d: Date): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const candidates = [new Date(Date.UTC(y, m, 1)), new Date(Date.UTC(y, m, 15)), new Date(Date.UTC(y, m, last)), new Date(Date.UTC(y, m + 1, 1))];
  let best = d;
  let bestDiff = 3.5 * DAY;
  for (const c of candidates) {
    const diff = Math.abs(c.getTime() - d.getTime());
    if (diff < bestDiff && c.getTime() >= d.getTime() - DAY) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

/** Same calendar day as `d` in `tz`, at `hour`:00 local time. */
export function atLocalHourInZone(d: Date, tz: string, hour: number): Date {
  const p = localParts(d, tz);
  return zonedToUtc(p.y, p.m, p.d, hour, 0, tz);
}
