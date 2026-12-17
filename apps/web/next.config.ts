import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The SDK is consumed from source inside the workspace.
  transpilePackages: ["@arrha/sdk"],
};

export default nextConfig;
