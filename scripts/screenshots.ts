/**
 * Regenerates the README showcase images (docs/screenshots/<name>.png) from the project files in
 * examples/designs (<name>.studio.json). Each design is opened in a running studio through
 * File › Open project and exported with Export › PNG at 1× scale, so the images are exactly the artboard
 * size (1080×1350, 1080×1080 or 1080×1920) and use the studio's own renderer.
 *
 * Usage:
 *   bun run dev                                          # in another terminal; note the studio URL
 *   bun scripts/screenshots.ts --url http://localhost:3001
 *   bun scripts/screenshots.ts --url http://localhost:3001 05-salomon-xt6   # only some designs
 *
 * Options:
 *   --url <url>   Studio URL (default http://localhost:3000).
 *   --out <dir>   Output folder (default docs/screenshots).
 *   [names…]      Only these designs (file names without .studio.json).
 *
 * Needs network access for Google Fonts. docs/screenshots/studio.png (the whole studio with an agent
 * conversation) is taken by hand and is not regenerated.
 */
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const ROOT = path.join(import.meta.dir, "..");
const DESIGNS_DIR = path.join(ROOT, "examples/designs");
const SUFFIX = ".studio.json";

const { values, positionals } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		url: { type: "string", default: "http://localhost:3000" },
		out: { type: "string", default: path.join(ROOT, "docs/screenshots") },
	},
	allowPositionals: true,
});

const url = values.url;
const outDir = path.resolve(values.out);
const all = readdirSync(DESIGNS_DIR)
	.filter((f) => f.endsWith(SUFFIX))
	.map((f) => f.slice(0, -SUFFIX.length))
	.sort();
const unknown = positionals.filter((name) => !all.includes(name));
if (unknown.length) {
	console.error(`Unknown design(s): ${unknown.join(", ")}. Available: ${all.join(", ")}`);
	process.exit(1);
}
const names = positionals.length ? positionals : all;

try {
	await fetch(url);
} catch {
	console.error(`No studio at ${url}. Start it with \`bun run dev\` and pass its URL with --url.`);
	process.exit(1);
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
	// A fresh context has an empty IndexedDB, so the studio never restores someone's autosaved design.
	const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
	const page = await context.newPage();
	page.on("pageerror", (err) => console.error(`Page error: ${err.message}`));
	await page.goto(url);
	await page.locator("#layerTree .layer-row").first().waitFor({ timeout: 60_000 });

	for (const name of names) {
		const file = `${name}${SUFFIX}`;
		await page.locator("#menubar .menu-btn", { hasText: "File" }).click();
		const chooser = page.waitForEvent("filechooser");
		await page.locator(".menu .menu-item", { hasText: "Open project" }).click();
		await (await chooser).setFiles(path.join(DESIGNS_DIR, file));
		await page
			.locator(".toast", { hasText: `Opened ${file}` })
			.first()
			.waitFor();
		// Let fonts and images settle before rendering.
		await page.evaluate(() => document.fonts.ready.then(() => undefined));
		await page.waitForLoadState("networkidle");

		await page.locator("#exportBtn").click();
		const dialog = page.locator("#exportDialog");
		await dialog.locator('input[name="format"][value="png"]').check();
		await dialog.locator('input[name="scope"][value="artboard"]').check();
		await dialog.locator("select").selectOption("1");
		const download = page.waitForEvent("download");
		await dialog.locator("button", { hasText: /^Export$/ }).click();
		const target = path.join(outDir, `${name}.png`);
		await (await download).saveAs(target);
		await dialog.waitFor({ state: "hidden" });
		console.log(`${path.relative(ROOT, target)}`);
	}
	await context.close();
} finally {
	await browser.close();
}
