import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, prepare, projectPath, test } from "./fixtures.ts";

/** The token the fake Vercel API (packages/deploy/scripts/fake-vercel.ts) accepts; the test server talks to it. */
const FAKE_TOKEN = "vercel_fake_token";
/** `PUBLISH_SCREENSHOTS=1` also saves docs/screenshots/publish/*.png. */
const SCREENSHOTS = process.env.PUBLISH_SCREENSHOTS ? path.join(import.meta.dirname, "../../../docs/screenshots/publish") : null;

async function shot(page: Page, name: string) {
	if (!SCREENSHOTS) return;
	await mkdir(SCREENSHOTS, { recursive: true });
	await page.screenshot({ path: path.join(SCREENSHOTS, name) });
}

test("publish a website: connect Vercel, publish, follow the build and get the live address", async ({ page, api, serverUrl, baseURL }) => {
	test.setTimeout(120_000);
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	await prepare(page, serverUrl, true);
	// Start disconnected (the server's settings outlive tests).
	await page.request.delete(`${serverUrl}/api/publish/vercel`, { headers: { Origin: new URL(baseURL ?? "http://localhost:3100").origin } });
	const project = await api.createWebsite("Publish", "blank");
	await page.goto(projectPath(project));

	const button = page.getByTestId("publish-button");
	await expect(button).toHaveText("Publish");
	await button.click();
	const popover = page.getByTestId("publish-popover");
	await expect(popover.getByRole("heading", { name: "Publish to Vercel" })).toBeVisible();
	await expect(popover.getByRole("link", { name: "Create a token" })).toHaveAttribute("href", "https://vercel.com/account/tokens");

	// A wrong token is refused with Vercel's reason, and never echoed.
	const token = popover.getByLabel("Vercel token");
	await token.fill("not-a-real-token");
	await popover.getByRole("button", { name: "Connect Vercel" }).click();
	await expect(popover.getByRole("alert")).toContainText("didn't accept the token");
	await token.fill(FAKE_TOKEN);
	await shot(page, "01-connect.png");
	await popover.getByRole("button", { name: "Connect Vercel" }).click();

	await expect(popover.getByRole("heading", { name: "Ready to publish" })).toBeVisible();
	await expect(popover).toContainText(/\d+ files · /);
	await expect(popover).toContainText("Vercel · Ada Lovelace");

	await popover.getByTestId("publish-start").click();
	await expect(button).toHaveText("Publishing…");
	await expect(page.getByTestId("publish-progress")).toContainText("Building on Vercel", { timeout: 60_000 });
	await popover.getByText("Build log").click();
	await expect(page.getByTestId("publish-log")).toContainText("Installing dependencies");
	await shot(page, "02-building.png");

	// The button follows the publish even with the popover closed (installing the preview may change bun.lock meanwhile).
	await expect(button).toHaveText(/^Live/, { timeout: 60_000 });
	// The popover is open state only: reopen it after a reload of the studio (hot reload while the tree changes).
	if (!(await popover.isVisible())) await button.click();
	const url = popover.getByTestId("publish-url");
	await expect(url).toHaveAttribute("href", /^https:\/\/e2e-.*-publish-[0-9a-f]{6}\.vercel\.app$/);
	await expect(popover.getByRole("heading", { name: "Live" })).toBeVisible();
	await expect(popover).toContainText("Updated just now");
	await shot(page, "03-live.png");

	// The site changed since: the button says so and offers the update.
	await api.writeFile(project, "app/page.tsx", "export default function Page() {\n  return <h1>Changed</h1>;\n}\n");
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(button).toHaveText("Live · Update", { timeout: 15_000 });
	if (!(await popover.isVisible())) await button.click();
	await expect(popover.getByTestId("publish-start")).toHaveText("Publish changes");

	await popover.getByRole("button", { name: "Disconnect" }).click();
	await expect(popover.getByRole("heading", { name: "Publish to Vercel" })).toBeVisible();
	expect(errors, "page errors").toEqual([]);
});
