import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const workspaceRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The opt-in testnet e2e run builds into its own folder (playwright.testnet.config.ts).
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // The SDK is consumed from source inside the workspace.
  transpilePackages: ["@arrha/sdk", "@arrha/relay"],
  // Production: a self-contained server (`.next/standalone`) that `deploy/app` installs.
  output: "standalone",
  // Trace files from the whole pnpm workspace, so the relay and its dependencies are included.
  outputFileTracingRoot: workspaceRoot,
  // Native module (the relay's SQLite state): loaded at run time, never bundled.
  serverExternalPackages: ["better-sqlite3"],
  // No "X-Powered-By: Next.js".
  poweredByHeader: false,
};

export default nextConfig;
