import { expect, layerCount, openEditor, prepare, projectPath, test } from "./fixtures.ts";

test.beforeEach(async ({ page, serverUrl }) => {
	await prepare(page, serverUrl, true);
});

test("Home lists a project created in the workspace", async ({ page, api }) => {
	const project = await api.createProject("Home card", { size: { width: 1080, height: 1350 } });
	await page.goto("/");
	const card = page.locator(`[data-testid="project-card"][data-project="${project.id}"]`);
	await expect(card).toBeVisible();
	await expect(card).toContainText(project.name);
	await expect(card.locator("a")).toHaveAttribute("href", projectPath(project));
});

test("New design creates a project of the chosen size and opens it", async ({ page, api }) => {
	await page.goto("/");
	await page.getByRole("button", { name: "New design" }).click();
	const dialog = page.getByTestId("new-design");
	await expect(dialog).toBeVisible();
	await dialog.getByRole("radio", { name: /Presentation slide/ }).click();
	await dialog.getByLabel("Name").fill(`${api.prefix} Deck`);
	await dialog.getByRole("button", { name: "Create design" }).click();

	await expect(page).toHaveURL(/\/p\/[a-z0-9-]+\/[a-z0-9-]+$/);
	await expect(page.locator("#artboard")).toHaveCSS("width", "1920px");
	await expect(page.locator("#artboard")).toHaveCSS("height", "1080px");
	await expect(page.getByTestId("project-name")).toHaveText(`${api.prefix} Deck`);

	const created = (await api.listProjects()).find((p) => p.name === `${api.prefix} Deck`);
	if (!created) throw new Error("New design didn't create a project");
	expect(created.size).toEqual({ width: 1920, height: 1080 });
	expect(page.url()).toContain(projectPath(created));
});

test("renames and deletes a project from All projects", async ({ page, api }) => {
	const project = await api.createProject("Rename me");
	await page.goto("/projects");
	await page.getByRole("searchbox", { name: "Search projects" }).fill(api.prefix);
	const card = page.locator(`[data-testid="project-card"][data-project="${project.id}"]`);
	await expect(card).toBeVisible();

	await card.getByRole("button", { name: `Actions for ${project.name}` }).click();
	await page.getByRole("menuitem", { name: "Rename…" }).click();
	const rename = page.getByTestId("rename-project");
	await expect(rename.getByLabel("Name")).toHaveValue(project.name);
	await rename.getByLabel("Name").fill(`${api.prefix} Renamed`);
	await page.keyboard.press("Enter");
	await expect(rename).toBeHidden();
	await expect(card).toContainText(`${api.prefix} Renamed`);
	expect((await api.getProject(project)).name).toBe(`${api.prefix} Renamed`);

	await card.getByRole("button", { name: `Actions for ${api.prefix} Renamed` }).click();
	await page.getByRole("menuitem", { name: "Delete…" }).click();
	const confirm = page.getByTestId("delete-project");
	await expect(confirm).toContainText(`${api.prefix} Renamed`);
	await confirm.getByRole("button", { name: "Delete" }).click();
	await expect(card).toHaveCount(0);
	expect((await api.listProjects()).some((p) => p.id === project.id)).toBe(false);
});

test("Ctrl+K finds a project and opens it", async ({ page, api }) => {
	const project = await api.createProject("Palette target");
	await page.goto("/");
	await expect(page.getByTestId("home")).toBeVisible();
	await page.keyboard.press("Control+k");
	const palette = page.getByTestId("command-palette");
	await expect(palette).toBeVisible();
	const input = palette.getByRole("combobox");
	await expect(input).toBeFocused();
	await input.fill(project.name);
	await expect(palette.getByRole("option").first()).toHaveText(new RegExp(project.name));
	await expect(palette.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
	await page.keyboard.press("Enter");

	await expect(page).toHaveURL(new RegExp(`${projectPath(project)}$`));
	await expect(page.getByTestId("project-name")).toHaveText(project.name);

	// The palette works in the editor too, and Esc closes it.
	await expect(page.locator("#agentStatusBadge")).toBeEnabled({ timeout: 60_000 });
	await page.keyboard.press("Control+k");
	await expect(palette).toBeVisible();
	await expect(palette.getByRole("option", { name: "Run setup again" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(palette).toBeHidden();
});

test("editor edits are saved to disk and survive a reload", async ({ page, api }) => {
	const project = await api.createProject("Persist", { size: { width: 800, height: 600 } });
	await openEditor(page, project);
	expect(await layerCount(page, "rect")).toBe(0);

	await page.locator("#viewport").focus();
	await page.keyboard.press("r");
	const box = await page.locator("#artboard").boundingBox();
	if (!box) throw new Error("Artboard is not visible");
	await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 6 });
	await page.mouse.up();
	await expect.poll(() => layerCount(page, "rect")).toBe(1);

	await expect.poll(async () => (await api.getDocument(project)).pages[0]?.artboards[0]?.html ?? "").toContain('data-type="rect"');
	await expect(page.getByTestId("save-state")).toHaveText("Saved");

	await page.reload();
	await expect(page.locator("#agentStatusBadge")).toBeEnabled({ timeout: 60_000 });
	await expect.poll(() => layerCount(page, "rect")).toBe(1);
});

test("an unknown project shows a way home", async ({ page }) => {
	await page.goto("/p/no-such-workspace/no-such-project");
	await expect(page.getByTestId("project-not-found")).toBeVisible();
	await expect(page.getByRole("link", { name: "Go to Home" })).toHaveAttribute("href", "/");
});
