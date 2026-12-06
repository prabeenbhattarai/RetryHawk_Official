import { handle } from "@/lib/server/http";
import { prisma } from "@retryhawk/db";
import { connectConfigured } from "@retryhawk/recovery";
import { currentSession } from "@/server/session";

export async function GET() {
  return handle(async () => {
    const s = await currentSession();
    if (!s) return { signedIn: false, configured: connectConfigured(), connection: null };
    const c = await prisma().connection.findFirst({ where: { merchantId: s.merchant.id, provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
    // Only the connected account's payments (none when not connected).
    const where = { merchantId: s.merchant.id, accountId: c?.externalAccountId ?? "__not_connected__" };
    const [failed, active, sum, customers] = await Promise.all([
      prisma().failedPayment.count({ where }),
      prisma().failedPayment.count({ where: { ...where, status: "active" } }),
      prisma().failedPayment.aggregate({ where, _sum: { amountMinor: true } }),
      prisma().failedPayment.groupBy({ by: ["customerId"], where }).then((g) => g.length),
    ]);
    return {
      signedIn: true,
      configured: connectConfigured(),
      connection: c ? { account: c.externalAccountId, livemode: c.livemode, connectedAt: c.connectedAt.toISOString(), providerRetriesEnabled: c.providerRetriesEnabled } : null,
      failedPayments: failed,
      imported: { invoices: failed, amount: sum._sum.amountMinor ?? 0, active, customers },
    };
  });
}
