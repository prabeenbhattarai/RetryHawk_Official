/**
 * Only same-site paths are allowed after sign-in. Rejects "//evil.com", "/\evil.com"
 * (browsers treat a backslash like a slash) and anything with a scheme.
 */
export function safeNext(next: string | null | undefined, fallback = "/dashboard") {
  if (!next || typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || /[\u0000-\u001f]/.test(next)) return fallback;
  try {
    const u = new URL(next, "https://retryhawk.invalid");
    return u.origin === "https://retryhawk.invalid" ? u.pathname + u.search + u.hash : fallback;
  } catch {
    return fallback;
  }
}
