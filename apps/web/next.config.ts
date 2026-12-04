import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	// The editor engine attaches window listeners once at startup; StrictMode's double mount would duplicate them.
	reactStrictMode: false,
	// Next's dev badge sits on top of the workspace sidebar's footer.
	devIndicators: false,
	// Workspace packages ship source, not build output.
	transpilePackages: ["@design-studio/editor-engine", "@design-studio/protocol", "@design-studio/document", "@design-studio/workspace"],
};

export default nextConfig;
