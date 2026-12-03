// Card network retry rules. Breaking these can lead to fines or the issuer
// blocking the merchant, so they are hard limits, never overridden by review.
//
// Values are deliberately conservative. Confirm against the current Visa
// and Mastercard rules before going live, as networks revise them.

export type CardBrand = "visa" | "mastercard" | "amex" | "discover" | "rupay";

export const NETWORK_RETRY_LIMITS: Record<CardBrand, { max: number; windowDays: number }> = {
  visa: { max: 15, windowDays: 30 },
  mastercard: { max: 10, windowDays: 30 },
  amex: { max: 15, windowDays: 30 },
  discover: { max: 15, windowDays: 30 },
  rupay: { max: 10, windowDays: 30 },
};

export interface AdviceResult {
  blocked: boolean;
  /** The issuer says new card details exist (account updater or customer update). */
  needsNewCard?: boolean;
  /** Earliest retry in hours, when the issuer asks to wait. */
  waitHours?: number;
  reason?: string;
}

/**
 * Interpret network advice codes returned with a decline.
 * Mastercard Merchant Advice Codes (MAC) and Visa decline categories.
 */
export function interpretAdvice(brand: string, advice?: string | null): AdviceResult {
  if (!advice) return { blocked: false };
  const a = advice.toUpperCase();
  if (brand === "mastercard") {
    if (a === "01") return { blocked: true, needsNewCard: true, reason: "Mastercard advice 01: updated card details are available, do not retry the old card" };
    if (a === "02") return { blocked: false, waitHours: 72, reason: "Mastercard advice 02: try again later, wait at least 72 hours" };
    if (a === "03" || a === "21") return { blocked: true, reason: `Mastercard advice ${a}: do not try again` };
    if (a === "24" || a === "25" || a === "26" || a === "27" || a === "28" || a === "29" || a === "30") return { blocked: false, waitHours: 24, reason: `Mastercard advice ${a}: retry after a waiting period` };
  }
  if (brand === "visa") {
    if (a === "R0" || a === "R1" || a === "R3") return { blocked: true, reason: `Visa ${a}: the cardholder stopped this recurring payment` };
    if (a === "CAT1") return { blocked: true, reason: "Visa category 1 decline: the issuer will never approve this card" };
  }
  return { blocked: false };
}

export function networkLimit(brand: string) {
  return NETWORK_RETRY_LIMITS[brand as CardBrand] ?? { max: 10, windowDays: 30 };
}
