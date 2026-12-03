// Country and currency helpers used when turning provider data into a
// DecisionContext.

/** Primary timezone per country, used when the customer's own isn't known. */
export const COUNTRY_TIMEZONE: Record<string, string> = {
  US: "America/New_York", CA: "America/Toronto", MX: "America/Mexico_City", BR: "America/Sao_Paulo", AR: "America/Argentina/Buenos_Aires",
  GB: "Europe/London", IE: "Europe/Dublin", DE: "Europe/Berlin", FR: "Europe/Paris", NL: "Europe/Amsterdam", ES: "Europe/Madrid", IT: "Europe/Rome",
  SE: "Europe/Stockholm", NO: "Europe/Oslo", DK: "Europe/Copenhagen", FI: "Europe/Helsinki", PL: "Europe/Warsaw", PT: "Europe/Lisbon", CH: "Europe/Zurich",
  AU: "Australia/Sydney", NZ: "Pacific/Auckland", IN: "Asia/Kolkata", SG: "Asia/Singapore", JP: "Asia/Tokyo", KR: "Asia/Seoul", HK: "Asia/Hong_Kong",
  AE: "Asia/Dubai", ZA: "Africa/Johannesburg", NG: "Africa/Lagos", KE: "Africa/Nairobi", ID: "Asia/Jakarta", PH: "Asia/Manila", MY: "Asia/Kuala_Lumpur", TH: "Asia/Bangkok",
};

export const timezoneForCountry = (country?: string | null, fallback = "UTC") => (country && COUNTRY_TIMEZONE[country.toUpperCase()]) || fallback;

/** Currencies Stripe sends in whole units (no cents). */
export const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);

/**
 * Approximate USD rates, only for comparing amounts against review
 * thresholds. Replace with a daily rates feed before relying on it for money.
 */
export const APPROX_USD_RATE: Record<string, number> = {
  USD: 1, EUR: 1.08, GBP: 1.27, AUD: 0.66, NZD: 0.6, CAD: 0.73, INR: 0.012, BRL: 0.19, JPY: 0.0067, SGD: 0.74, CHF: 1.12, SEK: 0.095, MXN: 0.055, ZAR: 0.055,
};

/** Provider minor units to a decimal amount in the same currency. */
export function toMajor(amountMinor: number, currency: string) {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? amountMinor : amountMinor / 100;
}

/** Approximate USD value of a provider amount (major units). */
export function approxUsd(amountMinor: number, currency: string) {
  return Math.round(toMajor(amountMinor, currency) * (APPROX_USD_RATE[currency.toUpperCase()] ?? 1) * 100) / 100;
}
