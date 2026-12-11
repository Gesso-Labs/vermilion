import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The studio runs on its own port so it never collides with `bun run dev` (3000/3001) or other local apps.
const PORT = Number(process.env.E2E_PORT || 3100);
const BASE_URL = process.env.E2E_BASE_URL || `http://localhost:${PORT}`;

// The local server (workspace API). Unless E2E_SERVER_URL points at a running one, the tests start their own with
// throwaway workspaces and settings, so they never touch ~/Vermilion. Tests reach it through the studio's `?serverUrl`
// override (see fixtures.ts) and delete every project they create either way.
const SERVER_PORT = Number(process.env.E2E_SERVER_PORT || 4410);
const ownServer = !process.env.E2E_SERVER_URL;
process.env.E2E_SERVER_URL ||= `http://localhost:${SERVER_PORT}`;
const serverHome = path.join(tmpdir(), "vermilion-e2e");
// The test server publishes to a fake Vercel API (packages/deploy/scripts/fake-vercel.ts) on this port.
const FAKE_VERCEL_PORT = Number(process.env.E2E_FAKE_VERCEL_PORT || 4411);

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
	webServer: [
		// Next.js allows one `next dev` per app, so when `bun run dev` is already running, point the tests at it
		// instead: E2E_BASE_URL=http://localhost:3001.
		...(process.env.E2E_BASE_URL
			? []
			: [
					{
						command: `bun run dev --port ${PORT}`,
						cwd: "../../apps/web",
						url: BASE_URL,
						reuseExistingServer: !process.env.CI,
						timeout: 180_000,
						stdout: "ignore" as const,
						stderr: "pipe" as const,
					},
				]),
		...(ownServer
			? [
					{
						command: "bun src/index.ts",
						cwd: "../../apps/server",
						url: `http://localhost:${SERVER_PORT}/health`,
						env: {
							AGENT_PORT: String(SERVER_PORT),
							VERMILION_HOME: path.join(serverHome, "home"),
							VERMILION_CONFIG: path.join(serverHome, "config.json"),
							VERCEL_API_URL: `http://localhost:${FAKE_VERCEL_PORT}`,
						},
						reuseExistingServer: !process.env.CI,
						timeout: 60_000,
						stdout: "ignore" as const,
						stderr: "pipe" as const,
					},
					{
						command: `bun scripts/fake-vercel.ts --port ${FAKE_VERCEL_PORT}`,
						cwd: "../../packages/deploy",
						url: `http://localhost:${FAKE_VERCEL_PORT}/health`,
						reuseExistingServer: !process.env.CI,
						timeout: 30_000,
						stdout: "ignore" as const,
						stderr: "pipe" as const,
					},
				]
			: []),
	],
});
