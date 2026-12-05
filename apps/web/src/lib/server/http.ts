import "server-only";

// Response helpers for route handlers.

const isDev = process.env.NODE_ENV !== "production";

/** Localhost only: a short artificial delay so loading states are visible. Never in production. */
export const delay = (ms = 180 + Math.random() * 220) => (isDev ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export async function ok<T>(data: T, init?: ResponseInit) {
  await delay();
  return Response.json(data, init);
}

export async function fail(message: string, status = 400, reason?: string) {
  await delay(120);
  return Response.json({ error: message, reason }, { status });
}

/**
 * Errors we wrote on purpose (validation, "not found", HttpError, AuthError...) are shown
 * to the user. Anything else (database, network, bugs) is logged and replaced by a
 * generic message, so internals like table or field names never reach the browser.
 */
function isInternal(e: unknown) {
  if (!(e instanceof Error)) return true;
  const name = e.constructor?.name ?? e.name;
  return /^Prisma|^PrismaClient|^(Type|Reference|Syntax|Range|Eval)Error$|Stripe(API|Connection|Authentication|RateLimit|Permission)?Error/.test(name) || (e as { code?: unknown }).code === "ECONNREFUSED";
}

export async function handle<T>(fn: () => T | Promise<T>) {
  try {
    return await ok(await fn());
  } catch (e) {
    const reason = e && typeof e === "object" && "reason" in e ? String((e as { reason?: string }).reason ?? "") || undefined : undefined;
    const declared = e && typeof e === "object" && "status" in e && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : undefined;
    if (declared === undefined && isInternal(e)) {
      console.error(e);
      return fail("Something went wrong on our side. Please try again.", 500);
    }
    const status = declared ?? 400;
    if (status >= 500) console.error(e);
    return fail(e instanceof Error ? e.message : "Something went wrong", status, reason);
  }
}

export type Ctx<K extends string> = { params: Promise<Record<K, string>> };
