-- Subscriptions, credits and success fees.
ALTER TABLE "Merchant" ALTER COLUMN "plan" SET DEFAULT 'free';
-- Nobody has paid yet: every existing company starts on Free.
UPDATE "Merchant" SET "plan" = 'free';
ALTER TABLE "Merchant" ADD COLUMN "billingCustomerId" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "subscriptionId" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "subscriptionStatus" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "currentPeriodEnd" TIMESTAMP(3);
ALTER TABLE "Merchant" ADD COLUMN "trialEndsAt" TIMESTAMP(3);
ALTER TABLE "Merchant" ADD COLUMN "creditBalance" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Merchant" ADD COLUMN "feeWaiverLeftCents" INTEGER NOT NULL DEFAULT 10000;

CREATE TABLE "CreditEntry" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "failedPaymentId" TEXT,
    "note" TEXT,
    CONSTRAINT "CreditEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreditEntry_merchantId_at_idx" ON "CreditEntry"("merchantId", "at");
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SuccessFee" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "failedPaymentId" TEXT NOT NULL,
    "recoveredAt" TIMESTAMP(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "usdCents" INTEGER NOT NULL,
    "feePct" DOUBLE PRECISION NOT NULL,
    "waivedCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "plan" TEXT NOT NULL,
    "recoveredBy" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "stripeInvoiceItemId" TEXT,
    CONSTRAINT "SuccessFee_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SuccessFee_failedPaymentId_key" ON "SuccessFee"("failedPaymentId");
CREATE INDEX "SuccessFee_merchantId_recoveredAt_idx" ON "SuccessFee"("merchantId", "recoveredAt");
ALTER TABLE "SuccessFee" ADD CONSTRAINT "SuccessFee_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
