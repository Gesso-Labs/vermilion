import { expect, prepare, test } from "./fixtures.ts";

test.beforeEach(async ({ page, serverUrl }) => {
	await prepare(page, serverUrl, true);
});

test("Home shows websites the agent built, and a card opens its story", async ({ page }) => {
	await page.goto("/");
	const showcase = page.getByTestId("showcase");
	const cards = showcase.locator("[data-showcase]");
	await expect(cards).toHaveCount(3);

	// Recordings load once their card nears the viewport.
	await showcase.scrollIntoViewIfNeeded();
	await expect(cards.first().locator("video")).toHaveAttribute("src", /\/showcase\/mons\.mp4$/);

	const card = page.getByRole("button", { name: "Blendy", exact: true });
	await card.click();
	const dialog = page.getByRole("dialog", { name: "Blendy" });
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole("link", { name: "View source" })).toHaveAttribute(
		"href",
		/^https:\/\/github\.com\/.+\/tree\/main\/examples\/websites\/blendy-smoothies$/,
	);
	await expect(dialog).toContainText("Claude Sonnet 5.5");

	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(card).toBeFocused();
});

test("Build something like this starts a website with the project's prompt", async ({ page }) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Blendy", exact: true }).click();
	await page.getByRole("dialog", { name: "Blendy" }).getByRole("button", { name: "Build something like this" }).click();

	const newDesign = page.getByTestId("new-design");
	await expect(newDesign).toBeVisible();
	await expect(newDesign.getByRole("radio", { name: /Blank site/ })).toHaveAttribute("aria-checked", "true");
	await expect(newDesign.getByLabel("First prompt")).toHaveValue(/^Landing page for “Blendy”/);
	await expect(page.getByRole("dialog", { name: "Blendy" })).toHaveCount(0);
});
