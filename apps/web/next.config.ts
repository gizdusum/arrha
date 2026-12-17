import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The opt-in testnet e2e run builds into its own folder (playwright.testnet.config.ts).
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // The SDK is consumed from source inside the workspace.
  transpilePackages: ["@arrha/sdk", "@arrha/relay"],
};

export default nextConfig;
