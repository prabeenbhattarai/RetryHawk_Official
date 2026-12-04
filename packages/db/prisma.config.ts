import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma 7 config. DATABASE_URL comes from packages/db/.env locally and
// from the host's environment variables in production.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Migrations use DIRECT_URL when set: hosted Postgres like Neon gives a
  // pooled URL for the app (DATABASE_URL) and a direct one for schema changes.
  // `prisma generate` doesn't connect, so CI and Vercel builds work without either.
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "postgresql://placeholder@localhost:5432/placeholder" },
});
