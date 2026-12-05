/**
 * Spreadsheet apps run cells that start with = + - @ (or tab / carriage return) as formulas.
 * Customer names come from Stripe, so prefix those with an apostrophe to keep them as text.
 */
export function csvSafe(v: unknown) {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
}
