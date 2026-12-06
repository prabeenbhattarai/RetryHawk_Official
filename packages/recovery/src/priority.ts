import { approxUsd } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";

// Which work goes first when a company has more due steps than its hourly limit.
// Ranked by expected money recovered: amount (in USD, so currencies compare) times how
// often that kind of decline recovers. Ties go to the oldest failure.

/** Rough share of each decline type that recovery wins back. */
export const RECOVERY_LIKELIHOOD: Record<string, number> = {
  AUTH_REQUIRED: 0.7, // the customer just needs to confirm with their bank
  SOFT: 0.6, // insufficient funds, temporary bank issues
  UNKNOWN: 0.4,
  HARD: 0.3, // needs a new card: only a card update helps
  FRAUD: 0.05, // lost or stolen: almost never
};

export interface PriorityInput {
  amountMinor: number;
  currency: string;
  declineCategory: string;
  failedAt: Date;
}

export function priorityScore(p: PriorityInput) {
  return approxUsd(p.amountMinor, p.currency) * (RECOVERY_LIKELIHOOD[p.declineCategory] ?? 0.4);
}

/** Highest expected recovery first; oldest failure first on ties. */
export function byPriority<T extends PriorityInput>(a: T, b: T) {
  return priorityScore(b) - priorityScore(a) || a.failedAt.getTime() - b.failedAt.getTime();
}

const HOUR = 3600_000;

/** Steps already run for a company in the last hour (engine and owner actions alike). */
export async function stepsUsedThisHour(merchantId: string, now = new Date()) {
  return prisma().scheduledJob.count({ where: { status: "done", doneAt: { gt: new Date(now.getTime() - HOUR) }, failedPayment: { merchantId } } });
}

/** When the oldest step in the last hour stops counting, freeing a slot. */
export async function nextFreeSlotAt(merchantId: string, now = new Date()) {
  const oldest = await prisma().scheduledJob.findFirst({
    where: { status: "done", doneAt: { gt: new Date(now.getTime() - HOUR) }, failedPayment: { merchantId } },
    orderBy: { doneAt: "asc" },
    select: { doneAt: true },
  });
  return oldest?.doneAt ? new Date(oldest.doneAt.getTime() + HOUR) : null;
}
