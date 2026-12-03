import type { Page } from "@playwright/test";
import { expect, prepare, projectPath, test } from "./fixtures.ts";

/** The parts of a CodeMirror 5 editor the test drives. */
interface CodeMirrorLike {
	getValue(): string;
	posFromIndex(index: number): unknown;
	replaceRange(text: string, from: unknown, to: unknown): void;
}

/** In the website editor's code panel (CodeMirror 5), replaces `from` with `to` as if typed. */
async function editCode(page: Page, from: string, to: string) {
	await page.evaluate(
		([a, b]) => {
			const host: (Element & { CodeMirror?: CodeMirrorLike }) | null = document.querySelector('[data-testid="code-dock"] .CodeMirror');
			const cm = host?.CodeMirror;
			if (!cm) throw new Error("Code panel editor not found");
			const index = cm.getValue().indexOf(a);
			if (index < 0) throw new Error(`"${a}" isn't in the open file`);
			cm.replaceRange(b, cm.posFromIndex(index), cm.posFromIndex(index + a.length));
		},
		[from, to] as const,
	);
}

test("a website project runs its dev server, previews in device frames and hot-reloads code edits", async ({ page, api, serverUrl }) => {
	// The first open runs `bun install` and `next dev` for the new project.
	test.slow();
	test.setTimeout(420_000);
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	await prepare(page, serverUrl, true);
	const project = await api.createWebsite("Site", "blank");
	expect(project.type).toBe("website");

	await page.goto(projectPath(project));
	await expect(page.getByTestId("project-name")).toHaveText(project.name);
	const status = page.getByTestId("dev-status");
	await expect(status).toHaveAttribute("data-state", "running", { timeout: 300_000 });
	await expect(status).toHaveText("Running");

	// The blank template's page shows the project name as its heading.
	const desktop = page.frameLocator('iframe[title="Desktop preview"]');
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText(project.name, { timeout: 90_000 });

	// Pages panel: the home route.
	await expect(page.getByTestId("site-pages").getByRole("button", { name: "/", exact: true })).toBeVisible();

	// Viewports: one frame at the device's real width, or all three side by side.
	const frames = page.locator(".site-iframe");
	await expect(frames).toHaveCount(1);
	await expect(frames).toHaveCSS("width", "1440px");
	await page.getByRole("radio", { name: "Mobile" }).click();
	await expect(page.locator('iframe[title="Mobile preview"]')).toHaveCSS("width", "390px");
	await page.getByRole("radio", { name: "All three" }).click();
	await expect(frames).toHaveCount(3);
	await expect(page.locator('iframe[title="Mobile preview"]')).toHaveCSS("width", "390px");
	await expect(page.locator('iframe[title="Tablet preview"]')).toHaveCSS("width", "834px");
	await expect(page.locator('iframe[title="Desktop preview"]')).toHaveCSS("width", "1440px");
	const boxes = await Promise.all(["Mobile", "Tablet", "Desktop"].map((d) => page.locator(`iframe[title="${d} preview"]`).boundingBox()));
	const [mobileBox, tabletBox, desktopBox] = boxes;
	if (!mobileBox || !tabletBox || !desktopBox) throw new Error("A preview frame isn't laid out");
	expect(mobileBox.width).toBeLessThan(tabletBox.width);
	expect(tabletBox.width).toBeLessThan(desktopBox.width);
	await page.getByRole("radio", { name: "Desktop" }).click();
	await expect(frames).toHaveCount(1);

	// Edit app/page.tsx in the code panel: saved to disk, and the dev server hot-reloads the preview.
	await page.locator('[data-testid="site-files"] [data-path="app/page.tsx"]').click();
	const codeStatus = page.getByTestId("code-status");
	await expect(codeStatus).toHaveAttribute("data-state", "clean");
	await editCode(page, "{name}</h1>", "Edited in Vermilion</h1>");
	await expect(codeStatus).toHaveText("Saved to disk");
	expect(await api.readFile(project, "app/page.tsx")).toContain("Edited in Vermilion</h1>");
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText("Edited in Vermilion", { timeout: 60_000 });

	expect(errors, "page errors").toEqual([]);
});
