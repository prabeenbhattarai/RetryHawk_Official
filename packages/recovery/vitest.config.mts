import { defineConfig } from "vitest/config";

// Integration tests use their own database, never the dev one.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 30_000,
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://retryhawk@localhost:5433/retryhawk_test", RETRYHAWK_DRY_RUN: "true" },
  },
});
