import { defineConfig, devices } from "@playwright/test";

// The studio runs on its own port so it never collides with `bun run dev` (3000/3001) or other local apps.
const PORT = Number(process.env.E2E_PORT || 3100);
const BASE_URL = process.env.E2E_BASE_URL || `http://localhost:${PORT}`;

export default defineConfig({
	testDir: "./tests",
	// *.e2e.ts, not *.test.ts / *.spec.ts, so the root `bun test` never picks these files up.
	testMatch: "**/*.e2e.ts",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
	timeout: 60_000,
	expect: { timeout: 15_000 },
	use: {
		baseURL: BASE_URL,
		trace: "retain-on-failure",
		viewport: { width: 1600, height: 1000 },
	},
	projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1600, height: 1000 } } }],
	// Only the Next.js studio: the tests never talk to an agent server. Next.js allows one `next dev` per app, so
	// when `bun run dev` is already running, point the tests at it instead: E2E_BASE_URL=http://localhost:3001.
	webServer: process.env.E2E_BASE_URL
		? undefined
		: {
				command: `bun run dev --port ${PORT}`,
				cwd: "../../apps/web",
				url: BASE_URL,
				reuseExistingServer: !process.env.CI,
				timeout: 180_000,
				stdout: "ignore",
				stderr: "pipe",
			},
});
