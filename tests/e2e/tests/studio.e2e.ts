import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { codePanelText, EXAMPLES_DIR, exampleArtboard, expect, layerCount, test } from "./fixtures.ts";

test("opens a canvas project from disk", async ({ studio, project }) => {
	await expect(studio.locator("#artboard")).toHaveAttribute("data-name", "Nike React Gato — Feed 4:5");
	await expect(studio.locator('#artboard [data-type="text"][data-name="Headline"]')).toHaveText(/NIKE/);
	await expect(studio.locator('#artboard [data-type="vector"][data-name="Swoosh"]')).toBeVisible();
	await expect(studio.locator("#layerTree .layer-row")).toHaveCount(await layerCount(studio));
	expect(await studio.evaluate(() => "S" in window)).toBe(true);
	await expect(studio.locator("#menubar .menu-btn", { hasText: "File" })).toBeVisible();
	await expect(studio.getByTestId("project-name")).toHaveText(project.name);
	await expect(studio.getByTestId("save-state")).toHaveText("Saved");
});

test("font size edits in the properties panel update the layer and the code panel", async ({ studio }) => {
	const id = await studio.locator('#artboard [data-type="text"]').first().getAttribute("id");
	expect(id).toBeTruthy();
	await studio.locator(`#layerTree .layer-row[data-id="${id}"]`).click();
	await expect(studio.locator(`#layerTree .layer-row[data-id="${id}"]`)).toHaveClass(/selected/);

	const size = studio.locator('#props input[data-key="size"]');
	await size.fill("77");
	await size.press("Enter");

	await expect(studio.locator(`#artboard [id="${id}"]`)).toHaveCSS("font-size", "77px");
	// The code panel starts closed (Ctrl+J opens it).
	await studio.locator("#viewport").focus();
	await studio.keyboard.press("Control+KeyJ");
	await expect.poll(() => codePanelText(studio)).toContain("font-size: 77px");
});

test("draws a rectangle with the R tool and undoes it", async ({ studio }) => {
	const before = await layerCount(studio, "rect");
	await studio.locator("#viewport").focus();
	await studio.keyboard.press("r");
	await expect(studio.locator('#tools .tool-btn[data-tool="rect"]')).toHaveClass(/active/);

	const box = await studio.locator("#artboard").boundingBox();
	if (!box) throw new Error("Artboard is not visible");
	const x = box.x + box.width * 0.3;
	const y = box.y + box.height * 0.3;
	await studio.mouse.move(x, y);
	await studio.mouse.down();
	await studio.mouse.move(x + 80, y + 60, { steps: 5 });
	await studio.mouse.move(x + 160, y + 120, { steps: 5 });
	await studio.mouse.up();
	await expect.poll(() => layerCount(studio, "rect")).toBe(before + 1);

	await studio.keyboard.press("Control+z");
	await expect.poll(() => layerCount(studio, "rect")).toBe(before);
});

const examples = readdirSync(EXAMPLES_DIR).filter((f) => f.endsWith(".studio.json"));

test("has example designs to open", () => {
	expect(examples.length).toBeGreaterThan(0);
});

for (const file of examples) {
	test(`opens ${file} via File › Open project`, async ({ studio }) => {
		const html = exampleArtboard(file);
		const layers = html.split('data-type="').length - 1;
		const name = /data-name="([^"]*)"/.exec(html)?.[1];

		await studio.locator("#menubar .menu-btn", { hasText: "File" }).click();
		const chooser = studio.waitForEvent("filechooser");
		await studio.locator(".menu .menu-item", { hasText: "Open project" }).click();
		await (await chooser).setFiles(path.join(EXAMPLES_DIR, file));

		await expect(studio.locator(".toast", { hasText: `Opened ${file}` })).toBeVisible();
		await expect.poll(() => layerCount(studio)).toBe(layers);
		await expect(studio.locator("#layerTree .layer-row")).not.toHaveCount(0);
		if (name) await expect(studio.locator("#artboard")).toHaveAttribute("data-name", name);
	});
}

test("exports a PNG download", async ({ studio }) => {
	await studio.locator("#exportBtn").click();
	const dialog = studio.locator("#exportDialog");
	await expect(dialog).toBeVisible();
	await dialog.locator('input[name="format"][value="png"]').check();
	const download = studio.waitForEvent("download");
	await dialog.locator("button", { hasText: /^Export$/ }).click();
	const file = await download;
	expect(file.suggestedFilename()).toMatch(/\.png$/);
	const bytes = readFileSync(await file.path());
	expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
	await expect(dialog).toBeHidden();
});
