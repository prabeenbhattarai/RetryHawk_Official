#!/usr/bin/env node
// Applies pending Prisma migrations during a Vercel build, before `next build`.
// Runs from apps/web's `vercel-build` script.
//
// - Production deploys: always migrate. A missing database URL fails the build,
//   so a deploy that can't sign anyone in never goes live.
// - Preview deploys: skipped, because previews usually share the production
//   database and an unmerged branch must not change it. Set
//   RETRYHAWK_MIGRATE_PREVIEWS=true if your previews have their own database.
// - Outside Vercel: skipped (use `npm run db:migrate` / `npm run db:deploy`).
//
// `prisma migrate deploy` only applies committed migrations, never resets data,
// and takes a lock so two builds can't migrate at once.

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const log = (msg) => console.log(`[migrate-on-deploy] ${msg}`);

if (!env.VERCEL) {
  log("Not a Vercel build, skipping.");
  process.exit(0);
}
if (env.VERCEL_ENV !== "production" && env.RETRYHAWK_MIGRATE_PREVIEWS !== "true") {
  log(`${env.VERCEL_ENV ?? "unknown"} deploy, skipping (set RETRYHAWK_MIGRATE_PREVIEWS=true to migrate previews).`);
  process.exit(0);
}

// Migrations need a direct (unpooled) connection. Names cover a manual setup
// (DIRECT_URL) and Vercel's Neon integration (DATABASE_URL_UNPOOLED / POSTGRES_URL_NON_POOLING).
const url = [env.DIRECT_URL, env.DATABASE_URL_UNPOOLED, env.POSTGRES_URL_NON_POOLING, env.DATABASE_URL].map((v) => v?.trim()).find(Boolean);
if (!url) {
  console.error(
    "[migrate-on-deploy] No database URL. Add DATABASE_URL (pooled) and DIRECT_URL (direct) in Vercel > Settings > Environment Variables, or connect a Neon database under Storage, then redeploy.",
  );
  process.exit(1);
}
if (!env.DIRECT_URL && !env.DATABASE_URL_UNPOOLED && !env.POSTGRES_URL_NON_POOLING) {
  log("No direct URL found, migrating over DATABASE_URL. If it is a pooled URL and this fails, add DIRECT_URL.");
}

const dbPackage = resolve(dirname(fileURLToPath(import.meta.url)), "../packages/db");
log("Applying pending migrations...");
const r = spawnSync("npx", ["prisma", "migrate", "deploy"], { cwd: dbPackage, stdio: "inherit", env: { ...env, DIRECT_URL: url } });
if (r.status !== 0) {
  console.error("[migrate-on-deploy] Migrations failed, stopping the deploy. The live site keeps running the previous version.");
  process.exit(r.status ?? 1);
}
log("Database is up to date.");
