import "server-only";
import { HttpError } from "./session";

/** The visitor's IP. On Vercel, x-real-ip / the first x-forwarded-for entry are set by the platform. */
export function clientIp(req: Request) {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}

/** Parses a JSON body with a size cap; bad or oversized bodies become a clean 400/413. */
export async function readJson<T>(req: Request, maxBytes = 64_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError("That request is too large.", 413);
  try {
    const v = JSON.parse(text || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as T;
  } catch {
    throw new HttpError("The request body isn't valid JSON.", 400);
  }
}
