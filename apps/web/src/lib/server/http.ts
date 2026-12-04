import "server-only";

// Small helpers for the mock API. A short artificial delay makes loading
// states visible on localhost, like a real network round-trip would.
export const delay = (ms = 180 + Math.random() * 220) => new Promise((r) => setTimeout(r, ms));

export async function ok<T>(data: T, init?: ResponseInit) {
  await delay();
  return Response.json(data, init);
}

export async function fail(message: string, status = 400, reason?: string) {
  await delay(120);
  return Response.json({ error: message, reason }, { status });
}

export async function handle<T>(fn: () => T | Promise<T>) {
  try {
    return await ok(await fn());
  } catch (e) {
    const reason = e && typeof e === "object" && "reason" in e ? String((e as { reason?: string }).reason ?? "") || undefined : undefined;
    const status = e && typeof e === "object" && "status" in e && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : 400;
    if (status >= 500) console.error(e);
    return fail(e instanceof Error ? e.message : "Something went wrong", status, reason);
  }
}

export type Ctx<K extends string> = { params: Promise<Record<K, string>> };
