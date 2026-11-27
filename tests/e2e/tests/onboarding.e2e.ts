import { expect, test } from "./fixtures.ts";

test("first run: keyboard through onboarding without an agent server, brand persists, setup reopens", async ({ firstRun: page }) => {
	const onboarding = page.getByTestId("onboarding");
	await expect(onboarding).toBeVisible();

	// Welcome: the heading has focus, Enter continues.
	await expect(page.getByRole("heading", { name: "Design and build with an agent that sees what it makes." })).toBeFocused();
	await page.keyboard.press("Enter");

	// Agent: the server is unreachable, so the offline help shows and Continue stays disabled.
	await expect(page.getByRole("heading", { name: "Choose your agent" })).toBeFocused();
	await expect(onboarding.getByText("The agent server isn't running")).toBeVisible();
	await expect(onboarding.getByRole("button", { name: "Continue" })).toBeDisabled();
	await onboarding.getByRole("button", { name: "Set up later" }).click();

	// Format: arrow keys move between cards and the preview morphs to the new aspect ratio.
	await expect(page.getByRole("heading", { name: "What are you making?" })).toBeFocused();
	const preview = page.getByTestId("onboarding-preview");
	await expect(preview).toHaveAttribute("data-aspect", "0.800");
	await onboarding.getByRole("radio", { name: /Instagram post/ }).focus();
	await page.keyboard.press("ArrowRight");
	const story = onboarding.getByRole("radio", { name: /^Story/ });
	await expect(story).toBeFocused();
	await expect(story).toHaveAttribute("aria-checked", "true");
	await expect(preview).toHaveAttribute("data-aspect", "0.563");
	await page.keyboard.press("Enter");

	// Brand: name + a preset palette.
	await expect(page.getByRole("heading", { name: "Your brand" })).toBeFocused();
	await onboarding.getByLabel("Brand name").fill("Lumen Roasters");
	await onboarding.getByRole("button", { name: "Grove" }).click();
	await expect(onboarding.getByLabel("Primary hex value")).toHaveValue("#2F7D57");
	await onboarding.getByRole("button", { name: "Continue" }).click();

	// First design: prefilled from format and brand; create applies brand + artboard and closes.
	await expect(page.getByRole("heading", { name: "Your first design" })).toBeFocused();
	await expect(onboarding.getByLabel("Describe your design")).toHaveValue(/Lumen Roasters/);
	await onboarding.getByRole("button", { name: "Create my design" }).click();
	await expect(onboarding).toBeHidden();
	await expect(page.locator("#artboard")).toHaveCSS("width", "1080px");
	await expect(page.locator("#artboard")).toHaveCSS("height", "1920px");
	expect(await page.evaluate(() => localStorage.getItem("vermilion.onboarding"))).toBe('{"version":1,"done":true}');

	// Reload: onboarding stays closed (the new artboard is empty, so wait for the badge instead of layers);
	// Help › Run setup again reopens it, seeded from the saved brand kit.
	await page.reload();
	await expect(page.locator("#agentStatusBadge")).toBeEnabled({ timeout: 60_000 });
	await expect(onboarding).toBeHidden();
	await page.locator("#menubar .menu-btn", { hasText: "Help" }).click();
	await page.getByText("Run setup again").click();
	await expect(onboarding).toBeVisible();
	await page.keyboard.press("Enter");
	await onboarding.getByRole("button", { name: "Set up later" }).click();
	await onboarding.getByRole("button", { name: "Continue" }).click();
	await expect(onboarding.getByLabel("Brand name")).toHaveValue("Lumen Roasters");
	await expect(onboarding.getByLabel("Primary hex value")).toHaveValue("#2F7D57");

	// Esc goes back a step.
	await page.keyboard.press("Escape");
	await expect(page.getByRole("heading", { name: "What are you making?" })).toBeFocused();
});

test("agent settings open from the status badge and close with Esc, returning focus", async ({ studio: page }) => {
	const badge = page.locator("#agentStatusBadge");
	await expect(badge).toBeEnabled();
	await badge.click();
	const dialog = page.getByTestId("agent-settings");
	await expect(dialog).toBeVisible();
	await expect(dialog.getByRole("heading", { name: "Agent settings" })).toBeFocused();
	await expect(dialog.getByText("bun run dev")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(badge).toBeFocused();
});
