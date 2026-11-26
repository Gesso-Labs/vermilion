// The engine runs in the browser. Next.js inlines these environment variables at build time.
declare const process: {
	env: {
		readonly NODE_ENV?: "development" | "production" | "test";
		readonly NEXT_PUBLIC_AGENT_URL?: string;
	};
};
