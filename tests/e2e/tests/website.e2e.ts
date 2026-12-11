import { rm } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, prepare, projectPath, test } from "./fixtures.ts";

/** The parts of a CodeMirror 5 editor the test drives. */
interface CodeMirrorLike {
	getValue(): string;
	posFromIndex(index: number): unknown;
	replaceRange(text: string, from: unknown, to: unknown): void;
}

/** The text of the website editor's code panel. */
const codeText = (page: Page) =>
	page.evaluate(() => {
		const host: (Element & { CodeMirror?: CodeMirrorLike }) | null = document.querySelector('[data-testid="code-editor"] .CodeMirror');
		if (!host?.CodeMirror) throw new Error("Code panel editor not found");
		return host.CodeMirror.getValue();
	});

/** In the website editor's code panel (CodeMirror 5), replaces `from` with `to` as if typed. */
async function editCode(page: Page, from: string, to: string) {
	await page.evaluate(
		([a, b]) => {
			const host: (Element & { CodeMirror?: CodeMirrorLike }) | null = document.querySelector('[data-testid="code-editor"] .CodeMirror');
			const cm = host?.CodeMirror;
			if (!cm) throw new Error("Code panel editor not found");
			const index = cm.getValue().indexOf(a);
			if (index < 0) throw new Error(`"${a}" isn't in the open file`);
			cm.replaceRange(b, cm.posFromIndex(index), cm.posFromIndex(index + a.length));
		},
		[from, to] as const,
	);
}

test("a website project runs its dev server, previews in device frames, hot-reloads code edits and follows changes live", async ({
	page,
	api,
	serverUrl,
}) => {
	// The first open runs `bun install` and `next dev` for the new project.
	test.slow();
	test.setTimeout(420_000);
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	// The agent socket carries the project's live changes.
	await prepare(page, serverUrl, true, { agentSocket: true });
	const project = await api.createWebsite("Site", "blank");
	expect(project.type).toBe("website");

	await page.goto(projectPath(project));
	await expect(page.getByTestId("project-name")).toHaveText(project.name);
	const status = page.getByTestId("dev-status");
	await expect(status).toHaveAttribute("data-state", "running", { timeout: 300_000 });
	await expect(status).toHaveText("Preview live");

	// The blank template's page shows the project name as its heading.
	const desktop = page.frameLocator('iframe[title="Desktop preview"]');
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText(project.name, { timeout: 90_000 });

	// The page select lists the home route.
	await expect(page.getByRole("combobox", { name: "Page" })).toHaveValue("/");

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
	// Back to one frame: it loads the page again. Let it finish before editing, or the hot reload races its hydration.
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText(project.name, { timeout: 60_000 });
	await page.waitForLoadState("networkidle");

	// The Code view: the project's structure and files, and an editor. Edit app/page.tsx: saved to disk, and the dev
	// server hot-reloads the preview.
	await page.getByRole("radio", { name: "Code" }).click();
	await expect(page.getByTestId("code-view")).toHaveAttribute("data-active", "true");
	await expect(page.getByTestId("site-pages").getByRole("button", { name: "/", exact: true })).toBeVisible();
	await page.locator('[data-testid="site-files"] [data-path="app/page.tsx"]').click();
	const codeStatus = page.getByTestId("code-status");
	await expect(codeStatus).toHaveAttribute("data-state", "clean");
	await editCode(page, "{name}</h1>", "Edited in Vermilion</h1>");
	await expect(codeStatus).toHaveText("Saved to disk");
	expect(await api.readFile(project, "app/page.tsx")).toContain("Edited in Vermilion</h1>");
	await page.getByRole("radio", { name: "Preview" }).click();
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText("Edited in Vermilion", { timeout: 60_000 });

	// A file written outside the editor appears in the Code view's tree without a reload, its new folder opened.
	await page.getByRole("radio", { name: "Code" }).click();
	const files = page.getByTestId("site-files");
	const note = files.locator('[data-path="components/live-note.tsx"]');
	await api.writeFile(project, "components/live-note.tsx", "export function LiveNote() {\n  return <p>Live</p>;\n}\n");
	await expect(note).toBeVisible({ timeout: 15_000 });
	await expect(files.getByRole("button", { name: "components" })).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator('[data-summary="Components"] dd')).toHaveText("1");

	// Removed on disk: it leaves the tree.
	await rm(path.join(await api.projectDir(project), "components", "live-note.tsx"));
	await expect(note).toHaveCount(0, { timeout: 15_000 });

	// Broken code: the preview shows the compile error with a link to its file; the open file follows the disk.
	await page.getByRole("radio", { name: "Preview" }).click();
	const good = await api.readFile(project, "app/page.tsx");
	const broken = good.replace("Edited in Vermilion</h1>", "Edited in Vermilion</h2>");
	await api.writeFile(project, "app/page.tsx", broken);
	await expect.poll(() => codeText(page), { timeout: 15_000 }).toBe(broken);
	const compileError = page.getByTestId("compile-error");
	await expect(compileError).toBeVisible({ timeout: 60_000 });
	await expect(page.getByTestId("compile-error-file")).toContainText("app/page.tsx");
	// The link opens the file in the Code view.
	await page.getByTestId("compile-error-file").click();
	await expect(page.getByTestId("code-view")).toHaveAttribute("data-active", "true");
	await expect(page.getByTestId("code-path")).toHaveText(/page\.tsx$/);

	// Fixed: the error goes and the page renders again.
	await page.getByRole("radio", { name: "Preview" }).click();
	await api.writeFile(project, "app/page.tsx", good);
	await expect(compileError).toHaveCount(0, { timeout: 60_000 });
	await expect(desktop.getByRole("heading", { level: 1 })).toHaveText("Edited in Vermilion", { timeout: 60_000 });

	expect(errors, "page errors").toEqual([]);
});
