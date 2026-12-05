-- When a Stripe webhook last changed this company's business data
ALTER TABLE "Merchant" ADD COLUMN "stripeChangedAt" TIMESTAMP(3);
