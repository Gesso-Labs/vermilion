import path from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

/** The editable showcase projects, opened by the file tests and the screenshot script. */
export const EXAMPLES_DIR = path.join(import.meta.dirname, "../../../examples/designs");

/** Only localhost is reachable: fonts, images and the agent server are outside the tests. */
const isLocal = (url: string) => {
	const { protocol, hostname } = new URL(url);
	if (protocol === "data:" || protocol === "blob:") return true;
	return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
};

interface StudioFixtures {
	/** The studio, loaded fresh (empty IndexedDB, so the starter template) with onboarding already done and no page errors allowed. */
	studio: Page;
	/** The studio on a first launch: onboarding not done yet, so it opens over the studio. No page errors allowed. */
	firstRun: Page;
}

/** Blocks everything outside localhost and the agent server, then loads the studio. */
async function openStudio(page: Page, onboardingDone: boolean) {
	await page.route(
		(url) => !isLocal(url.href),
		(route) => route.abort(),
	);
	// The agent server is not running; keep the studio from trying to reach one that happens to be.
	await page.routeWebSocket(/:4317\//, (ws) => ws.close());
	if (onboardingDone) {
		await page.addInitScript(() => localStorage.setItem("vermilion.onboarding", JSON.stringify({ version: 1, done: true })));
	}
	await page.goto("/");
	await expect(page.locator("#layerTree .layer-row").first()).toBeVisible({ timeout: 60_000 });
}

export const test = base.extend<StudioFixtures>({
	studio: async ({ page }, use) => {
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		await openStudio(page, true);
		await use(page);
		expect(errors, "page errors").toEqual([]);
	},
	firstRun: async ({ page }, use) => {
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		await openStudio(page, false);
		await use(page);
		expect(errors, "page errors").toEqual([]);
	},
});

export { expect };

/** Number of layers (including nested ones) on the artboard. */
export const layerCount = (page: Page, type?: string) =>
	page.locator(type ? `#artboard [data-type="${type}"]` : "#artboard [data-type]").count();

/** Current text of the code panel (a CodeMirror 5 editor). */
export const codePanelText = (page: Page) =>
	page.evaluate(() => {
		const host = document.querySelector("#codeBody .CodeMirror");
		const cm: unknown = host && "CodeMirror" in host ? host.CodeMirror : null;
		if (typeof cm !== "object" || cm === null || !("getValue" in cm) || typeof cm.getValue !== "function") {
			throw new Error("Code panel editor not found");
		}
		return String(cm.getValue());
	});
