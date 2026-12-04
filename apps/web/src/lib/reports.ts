import type { FailedPayment } from "./types";

const DAY = 86_400_000;

/** Report tables from a list of failed payments. Shared by demo and live data. `toUsd` returns USD minor units. */
export function buildReports(ps: FailedPayment[], toUsd: (minor: number, currency: string) => number) {
  const sum = (xs: FailedPayment[]) => xs.reduce((a, p) => a + toUsd(p.amount, p.currency), 0) / 100;
  const group = <K extends string>(key: (p: FailedPayment) => K) => {
    const m = new Map<K, FailedPayment[]>();
    for (const p of ps) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m.entries()].map(([k, xs]) => {
      const settled = xs.filter((p) => p.status !== "active" && p.status !== "paused");
      const rec = xs.filter((p) => p.status === "recovered");
      return { key: k, count: xs.length, failed: sum(xs), recovered: sum(rec), rate: settled.length ? rec.length / settled.length : 0 };
    }).sort((a, b) => b.failed - a.failed);
  };
  const monthly = new Map<string, { failed: number; recovered: number }>();
  for (const p of ps) {
    const k = p.failedAt.slice(0, 7);
    const m = monthly.get(k) ?? { failed: 0, recovered: 0 };
    m.failed += toUsd(p.amount, p.currency) / 100;
    if (p.status === "recovered") m.recovered += toUsd(p.amount, p.currency) / 100;
    monthly.set(k, m);
  }
  const ttr = [0, 1, 3, 7, 14, 21].map((lo, i, arr) => {
    const hi = arr[i + 1] ?? 999;
    const n = ps.filter((p) => p.status === "recovered" && p.recoveredAt).filter((p) => {
      const days = (new Date(p.recoveredAt!).getTime() - new Date(p.failedAt).getTime()) / DAY;
      return days >= lo && days < hi;
    }).length;
    return { bucket: hi === 999 ? `${lo}d+` : `${lo} to ${hi}d`, count: n };
  });
  return {
    byCode: group((p) => p.declineCode),
    byCountry: group((p) => p.customer.country),
    byBrand: group((p) => p.card.brand),
    byChannel: group((p) => (p.status === "recovered" ? p.recoveredBy ?? "organic" : "unrecovered")).filter((x) => x.key !== "unrecovered"),
    byPlan: group((p) => p.plan),
    monthly: [...monthly.entries()].sort().map(([month, v]) => ({ month, ...v })),
    timeToRecover: ttr,
    totals: { failed: sum(ps), recovered: sum(ps.filter((p) => p.status === "recovered")), count: ps.length },
  };
}

