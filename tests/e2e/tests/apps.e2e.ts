import { expect, prepare, projectPath, test } from "./fixtures.ts";

test("a web app opens in the code editor, and Screens maps its screens and links and opens one in the preview", async ({
	page,
	api,
	serverUrl,
}) => {
	// The first open runs `bun install` and `next dev` for the new project.
	test.slow();
	test.setTimeout(420_000);
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	await prepare(page, serverUrl, true, { agentSocket: true });
	const project = await api.createApp("Dashboard", "dashboard");
	expect(project.type).toBe("app");

	await page.goto(projectPath(project));
	await expect(page.getByTestId("project-name")).toHaveText(project.name);
	await expect(page.getByTestId("preview-view")).toHaveAttribute("data-active", "true");
	await expect(page.getByTestId("dev-status")).toHaveAttribute("data-state", "running", { timeout: 300_000 });
	const desktop = page.frameLocator('iframe[title="Desktop preview"]');
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText("Overview", { timeout: 90_000 });

	// Screens (Alt+3): one card per page, connectors for the links between them.
	await page.keyboard.press("Alt+3");
	await expect(page.getByTestId("screens-view")).toHaveAttribute("data-active", "true");
	const cards = page.locator('[data-testid="screen-card"]:not([data-missing])');
	await expect(cards).toHaveCount(5, { timeout: 30_000 });
	await expect(page.locator('[data-testid="screen-card"][data-route="/customers/[id]"]')).toHaveAttribute("data-dynamic", "true");
	expect(await page.getByTestId("screen-link").count()).toBeGreaterThan(0);
	await expect(page.getByTestId("screens-summary")).toContainText("5 screens");

	// A card opens its route in the preview.
	await page.locator('[data-testid="screen-card"][data-route="/orders"]').getByRole("button").click();
	await expect(page.getByTestId("preview-view")).toHaveAttribute("data-active", "true");
	await expect(page.getByRole("combobox", { name: "Page" })).toHaveValue("/orders");
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText("Orders", { timeout: 60_000 });

	expect(errors, "page errors").toEqual([]);
});
