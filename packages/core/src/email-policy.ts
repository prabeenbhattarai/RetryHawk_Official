// RetryHawk only onboards verified businesses. Free / personal mailbox
// providers are rejected at sign-up and sign-in; those users go to /contact.
export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "yahoo.com.au", "ymail.com", "outlook.com", "hotmail.com",
  "hotmail.co.uk", "live.com", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com",
  "pm.me", "gmx.com", "gmx.de", "mail.com", "yandex.com", "yandex.ru", "zoho.com", "tutanota.com", "hey.com",
  "fastmail.com", "qq.com", "163.com", "126.com", "rediffmail.com", "bigpond.com", "optusnet.com.au", "web.de",
]);
const DISPOSABLE = ["mailinator.", "tempmail", "10minutemail", "guerrillamail", "yopmail", "trashmail"];

export type EmailCheck = { ok: true; domain: string } | { ok: false; reason: "invalid" | "personal" | "disposable"; message: string };

export function checkBusinessEmail(raw: string): EmailCheck {
  const email = raw.trim().toLowerCase();
  const m = email.match(/^[^\s@]+@([a-z0-9-]+(\.[a-z0-9-]+)+)$/);
  if (!m) return { ok: false, reason: "invalid", message: "Enter a valid work email address." };
  const domain = m[1];
  if (DISPOSABLE.some((d) => domain.includes(d))) return { ok: false, reason: "disposable", message: "Disposable email addresses can't be used." };
  if (FREE_EMAIL_DOMAINS.has(domain))
    return { ok: false, reason: "personal", message: `${domain} is a personal email provider. Use your company email, or contact us if you run a sole-trader / personal business.` };
  return { ok: true, domain };
}

/** Does the company website belong to the same organisation as the email? */
export function domainsMatch(emailDomain: string, website: string) {
  const host = website.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];
  if (!host) return false;
  return emailDomain === host || emailDomain.endsWith("." + host) || host.endsWith("." + emailDomain);
}
