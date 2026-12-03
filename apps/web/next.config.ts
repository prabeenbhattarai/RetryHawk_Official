import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Shared TypeScript packages in this monorepo are compiled by Next directly.
  transpilePackages: ["@retryhawk/core", "@retryhawk/db"],
};

export default nextConfig;
