import { handle } from "@/lib/server/http";
import { prisma } from "@retryhawk/db";

/** Sole traders and personal businesses ask for a manual review here. */
export async function POST(req: Request) {
  const b = (await req.json()) as { name: string; email: string; business: string; website?: string; revenue?: string; provider?: string; message?: string };
  return handle(async () => {
    if (!b.name?.trim()) throw new Error("Tell us your name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email ?? "")) throw new Error("Enter a valid email address");
    if (!b.business?.trim()) throw new Error("Tell us what your business does");
    const row = await prisma().contactRequest.create({
      data: { name: b.name.trim().slice(0, 120), email: b.email.trim().toLowerCase(), business: b.business.trim().slice(0, 300), website: b.website?.slice(0, 200) || null, revenue: b.revenue ?? null, provider: b.provider ?? null, message: b.message?.slice(0, 2000) || null },
    });
    return { ok: true, reference: row.id.slice(-8).toUpperCase() };
  });
}
