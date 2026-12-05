-- Business metrics from the connected Stripe account
CREATE TABLE "StripeSnapshot" (
    "merchantId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StripeSnapshot_pkey" PRIMARY KEY ("merchantId")
);

CREATE TABLE "MetricDaily" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "currency" TEXT NOT NULL,
    "mrrMinor" INTEGER NOT NULL,
    "activeSubs" INTEGER NOT NULL,
    "revenue30" INTEGER NOT NULL,
    "successRate" DOUBLE PRECISION NOT NULL,
    CONSTRAINT "MetricDaily_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MetricDaily_merchantId_day_key" ON "MetricDaily"("merchantId", "day");

ALTER TABLE "StripeSnapshot" ADD CONSTRAINT "StripeSnapshot_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MetricDaily" ADD CONSTRAINT "MetricDaily_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
