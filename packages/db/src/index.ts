import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client";

export * from "./generated/client";

// One client per process. Dev hot reloads reuse it through globalThis so we
// don't open a new connection pool on every edit.
const g = globalThis as unknown as { __retryhawkPrisma?: PrismaClient };

export function prisma(): PrismaClient {
  if (!g.__retryhawkPrisma) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Copy packages/db/.env.example to apps/web/.env.local and adjust it.");
    g.__retryhawkPrisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  }
  return g.__retryhawkPrisma;
}
