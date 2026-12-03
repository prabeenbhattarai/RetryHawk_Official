import "dotenv/config";
import { CARD_UPDATE_SEQUENCE_STEPS, DEFAULT_POLICY, DEFAULT_SEQUENCE_STEPS, SCA_SEQUENCE_STEPS } from "@retryhawk/core";
import { prisma } from "./index";

// Creates one development merchant connected to whatever Stripe account
// `stripe listen` forwards events from. Safe to run more than once.
//
// Direct (non-Connect) webhooks carry no account id, so they are matched to
// the connection whose externalAccountId is "self". Real Connect accounts
// will be stored with their acct_... id when OAuth is added.

const MERCHANT_ID = "mrc_dev_northwind";

async function main() {
  const db = prisma();
  await db.merchant.upsert({
    where: { id: MERCHANT_ID },
    update: {},
    create: { id: MERCHANT_ID, name: "Northwind Labs (dev)", country: "AU", currency: "USD", timezone: "Australia/Sydney", plan: "growth", reviewPolicy: { ...DEFAULT_POLICY } },
  });
  await db.user.upsert({
    where: { email: "founder@northwind.io" },
    update: {},
    create: { merchantId: MERCHANT_ID, email: "founder@northwind.io", name: "Alex Rivera", role: "owner", twoFactor: true, verifiedAt: new Date() },
  });
  await db.connection.upsert({
    where: { provider_externalAccountId: { provider: "stripe", externalAccountId: "self" } },
    update: {},
    create: { merchantId: MERCHANT_ID, provider: "stripe", externalAccountId: "self", status: "active", livemode: false },
  });

  const sequences = [
    { id: "seq_dev_default", name: "Smart recovery", description: "21-day plan: decline-aware retries plus friendly reminders.", isDefault: true, appliesTo: ["SOFT", "UNKNOWN"], endAction: "cancel", steps: DEFAULT_SEQUENCE_STEPS },
    { id: "seq_dev_hard", name: "Card update first", description: "Hard and fraud declines: no blind retries, push the card update link.", isDefault: false, appliesTo: ["HARD", "FRAUD"], endAction: "unpaid", steps: CARD_UPDATE_SEQUENCE_STEPS },
    { id: "seq_dev_sca", name: "SCA / 3DS authentication", description: "Send the hosted payment page so customers can confirm with their bank.", isDefault: false, appliesTo: ["AUTH_REQUIRED"], endAction: "unpaid", steps: SCA_SEQUENCE_STEPS },
  ];
  for (const s of sequences) {
    await db.sequence.upsert({
      where: { id: s.id },
      update: {},
      create: { ...s, merchantId: MERCHANT_ID, steps: s.steps as unknown as object[] },
    });
  }
  const counts = { merchants: await db.merchant.count(), connections: await db.connection.count(), sequences: await db.sequence.count() };
  console.log("Seeded", counts);
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
