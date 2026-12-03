import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	// The editor engine attaches window listeners once at startup; StrictMode's double mount would duplicate them.
	reactStrictMode: false,
	// Workspace packages ship source, not build output.
	transpilePackages: ["@design-studio/editor-engine", "@design-studio/protocol", "@design-studio/document", "@design-studio/workspace"],
};

export default nextConfig;
