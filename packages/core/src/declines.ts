/** Normalised decline groups every provider maps into. */
export type DeclineCategory = "SOFT" | "HARD" | "AUTH_REQUIRED" | "FRAUD" | "UNKNOWN";

// Normalised decline classifier (spec §3.1). Provider-specific codes map to
// one of five internal categories that drive the recovery plan.
export interface DeclineInfo {
  code: string;
  category: DeclineCategory;
  label: string;
  advice: string;
  retry: boolean;
}

const MAP: Record<string, Omit<DeclineInfo, "code">> = {
  insufficient_funds: { category: "SOFT", label: "Insufficient funds", advice: "Retry near paydays (1st, 15th, last business day).", retry: true },
  generic_decline: { category: "SOFT", label: "Generic decline", advice: "Retry with back-off at different times of day.", retry: true },
  try_again_later: { category: "SOFT", label: "Try again later", advice: "Retry within 24h, then back off.", retry: true },
  processing_error: { category: "SOFT", label: "Processing error", advice: "Retry in a few hours. Usually temporary.", retry: true },
  do_not_honor: { category: "SOFT", label: "Do not honor", advice: "Limited retries plus a reminder message.", retry: true },
  card_velocity_exceeded: { category: "SOFT", label: "Velocity exceeded", advice: "Wait 24 to 48 hours before retrying.", retry: true },
  expired_card: { category: "HARD", label: "Expired card", advice: "Don't retry. Send a card update link now.", retry: false },
  incorrect_number: { category: "HARD", label: "Incorrect number", advice: "Don't retry. Send a card update link now.", retry: false },
  invalid_expiry_year: { category: "HARD", label: "Invalid expiry", advice: "Don't retry. Send a card update link now.", retry: false },
  card_not_supported: { category: "HARD", label: "Card not supported", advice: "Ask for a different payment method.", retry: false },
  authentication_required: { category: "AUTH_REQUIRED", label: "Authentication required", advice: "Send hosted payment link for 3DS/SCA.", retry: false },
  lost_card: { category: "FRAUD", label: "Lost card", advice: "Never retry. Send a card update link only.", retry: false },
  stolen_card: { category: "FRAUD", label: "Stolen card", advice: "Never retry. Send a card update link only.", retry: false },
  fraudulent: { category: "FRAUD", label: "Fraudulent", advice: "Never retry. Send a card update link only.", retry: false },
  pickup_card: { category: "FRAUD", label: "Pickup card", advice: "Never retry. Send a card update link only.", retry: false },
};

export const DECLINE_CODES = Object.keys(MAP);

export function classifyDecline(code: string): DeclineInfo {
  const hit = MAP[code];
  if (hit) return { code, ...hit };
  return { code, category: "UNKNOWN", label: code.replace(/_/g, " "), advice: "Treat as soft with conservative retries.", retry: true };
}

export const CATEGORY_META: Record<DeclineCategory, { label: string; short: string; tone: string; dot: string; description: string }> = {
  SOFT: { label: "Soft decline", short: "Soft", tone: "bg-amber-soft text-[#8a5a0c]", dot: "bg-amber", description: "Temporary. Smart retries recover most of these." },
  HARD: { label: "Hard decline", short: "Hard", tone: "bg-ember-soft text-[#9b2c1b]", dot: "bg-ember", description: "The card can't be charged and needs replacing." },
  AUTH_REQUIRED: { label: "Auth required", short: "SCA", tone: "bg-iris-soft text-[#323ba3]", dot: "bg-iris", description: "Customer must complete 3DS / SCA authentication." },
  FRAUD: { label: "Fraud / lost", short: "Fraud", tone: "bg-[#f1e4f5] text-[#6e2b85]", dot: "bg-[#9b4bb8]", description: "Never retried. Card-update link only." },
  UNKNOWN: { label: "Unknown", short: "Unknown", tone: "bg-paper-2 text-muted", dot: "bg-faint", description: "Unmapped code. Retried conservatively." },
};
