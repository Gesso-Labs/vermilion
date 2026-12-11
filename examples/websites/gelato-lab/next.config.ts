import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // This folder is the project root, even when a parent folder has a lockfile of its own.
  turbopack: { root: __dirname },
  // Keeps the preview and its screenshots free of the dev-mode badge.
  devIndicators: false,
  images: { qualities: [75, 90] },
};

export default nextConfig;
