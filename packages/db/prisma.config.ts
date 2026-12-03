import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma 7 config. DATABASE_URL comes from packages/db/.env locally and
// from the host's environment variables in production.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // `prisma generate` doesn't connect, so CI and Vercel builds can run it
  // without a database. Migrations and the app always need the real URL.
  datasource: { url: process.env.DATABASE_URL ?? "postgresql://placeholder@localhost:5432/placeholder" },
});
