export function money(minor: number, currency = "USD", opts: { compact?: boolean; cents?: boolean } = {}) {
  const v = minor / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: opts.compact && Math.abs(v) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: opts.cents ? 2 : opts.compact ? 1 : 0,
    minimumFractionDigits: opts.cents ? 2 : 0,
  }).format(v);
}

export const usd = (major: number, compact = false) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: compact && Math.abs(major) >= 10_000 ? "compact" : "standard", maximumFractionDigits: compact && Math.abs(major) >= 10_000 ? 1 : 0 }).format(major);

export const pct = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;
export const num = (n: number) => new Intl.NumberFormat("en-US").format(n);

export function delta(cur: number, prev: number) {
  if (!prev) return cur ? 1 : 0;
  return (cur - prev) / prev;
}

export function ago(iso: string, now = Date.now()) {
  const diff = (now - new Date(iso).getTime()) / 1000;
  const fut = diff < 0;
  const s = Math.abs(diff);
  const f = (n: number, u: string) => (fut ? `in ${n}${u}` : `${n}${u} ago`);
  if (s < 45) return fut ? "in a moment" : "just now";
  if (s < 3600) return f(Math.round(s / 60), "m");
  if (s < 86400) return f(Math.round(s / 3600), "h");
  if (s < 86400 * 30) return f(Math.round(s / 86400), "d");
  return f(Math.round(s / (86400 * 30)), "mo");
}

export function dateTime(iso: string) {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
export function date(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export const FLAGS: Record<string, string> = { US: "🇺🇸", AU: "🇦🇺", GB: "🇬🇧", DE: "🇩🇪", FR: "🇫🇷", IN: "🇮🇳", CA: "🇨🇦", BR: "🇧🇷", NZ: "🇳🇿", SG: "🇸🇬", JP: "🇯🇵" };
export const COUNTRY: Record<string, string> = { US: "United States", AU: "Australia", GB: "United Kingdom", DE: "Germany", FR: "France", IN: "India", CA: "Canada", BR: "Brazil", NZ: "New Zealand" };

export const initials = (name: string) => name.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
