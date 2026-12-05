import { handle } from "@/lib/server/http";
import { prisma } from "@retryhawk/db";
import { rateLimit } from "@retryhawk/recovery";
import { clientIp, readJson } from "@/server/request";

/** Sole traders and personal businesses ask for a manual review here. */
export async function POST(req: Request) {
  return handle(async () => {
    const b = await readJson<{ name?: string; email?: string; business?: string; website?: string; revenue?: string; provider?: string; message?: string }>(req, 8_000);
    await rateLimit(`contact:ip:${clientIp(req)}`, 5, 60 * 60);
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    if (!str(b.name, 120)) throw new Error("Tell us your name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(b.email, 200))) throw new Error("Enter a valid email address");
    if (!str(b.business, 300)) throw new Error("Tell us what your business does");
    const row = await prisma().contactRequest.create({
      data: {
        name: str(b.name, 120), email: str(b.email, 200).toLowerCase(), business: str(b.business, 300), website: str(b.website, 200) || null,
        revenue: str(b.revenue, 60) || null, provider: str(b.provider, 60) || null, message: str(b.message, 2000) || null,
      },
    });
    return { ok: true, reference: row.id.slice(-8).toUpperCase() };
  });
}
