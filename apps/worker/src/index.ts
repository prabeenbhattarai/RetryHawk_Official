import { config } from "dotenv";
import { fileURLToPath } from "node:url";

// RetryHawk worker: runs due recovery steps on a loop.
//
//   npm run worker                       every 30 seconds until stopped
//   npm run worker -- --once             one pass, then exit
//   npm run worker -- --once --as-of 2026-12-20T10:00:00Z
//                                        pretend it's that time (fast-forward for testing)
//
// Several workers can run at once; each invoice is leased to one of them.

config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });
config({ path: fileURLToPath(new URL("../../web/.env.local", import.meta.url)) });

const { runDue, isDryRun } = await import("@retryhawk/recovery");

const args = process.argv.slice(2);
const once = args.includes("--once");
const asOfArg = args.includes("--as-of") ? args[args.indexOf("--as-of") + 1] : undefined;
const intervalMs = Number(process.env.WORKER_INTERVAL_MS ?? 30_000);
const workerId = `worker_${process.pid}`;
let stopping = false;

async function tick() {
  const asOf = asOfArg ? new Date(asOfArg) : new Date();
  const s = await runDue({ asOf, workerId, simulate: !!asOfArg });
  if (s.claimed || s.expiredReviews || once) {
    console.log(`[${new Date().toISOString()}] as of ${s.asOf}: ${s.claimed} invoice(s), ${s.expiredReviews} review(s) timed out`);
    for (const r of s.results) console.log(`  ${r.paymentId}  ${r.outcome}`);
  }
}

console.log(`RetryHawk worker ${workerId} started${isDryRun() ? " in DRY RUN mode (no charges, Stripe untouched)" : ""}`);
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

do {
  try {
    await tick();
  } catch (e) {
    console.error("[worker] pass failed", e);
  }
  if (once) break;
  await new Promise((r) => setTimeout(r, intervalMs));
} while (!stopping);

process.exit(0);
