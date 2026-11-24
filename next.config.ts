import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	// The editor engine attaches window listeners once at startup; StrictMode's double mount would duplicate them.
	reactStrictMode: false,
};

export default nextConfig;
