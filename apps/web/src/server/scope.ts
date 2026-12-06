import "server-only";
import { prisma } from "@retryhawk/db";
import { requireMerchant } from "./session";

// Everything the dashboard shows belongs to the company's currently connected billing
// account. Disconnect and nothing shows; connect another Stripe account and only its
// data shows; reconnect the first one and its history comes back.

const NOT_CONNECTED = "__not_connected__";

export async function accountScope() {
  const session = await requireMerchant();
  const connection = await prisma().connection.findFirst({
    where: { merchantId: session.merchant.id, provider: "stripe", status: "active" },
    orderBy: { connectedAt: "desc" },
  });
  const merchantId = session.merchant.id;
  const accountId = connection?.externalAccountId ?? NOT_CONNECTED;
  return {
    session,
    merchantId,
    accountId,
    connection,
    /** Where-clause for this account's failed payments (matches nothing when not connected). */
    payments: { merchantId, accountId },
  };
}
