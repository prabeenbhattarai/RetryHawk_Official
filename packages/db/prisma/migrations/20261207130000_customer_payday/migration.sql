-- Learned per-customer payday pattern
ALTER TABLE "Customer" ADD COLUMN "paydayProfile" JSONB;
