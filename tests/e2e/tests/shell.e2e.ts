import type { Page, WebSocketRoute } from "@playwright/test";
import { expect, prepare, projectPath, type TestProject, test } from "./fixtures.ts";

/** The pending prompt Home hands to the editor (see PendingPrompt.tsx). */
const PENDING_PROMPT_KEY = "vermilion.pendingPrompt";

/** A `state` message of a fake agent server (protocol 6), busy or not, with this tab's project. */
function stateMessage(project: TestProject, busy: boolean) {
	return {
		type: "state",
		protocol: 6,
		agent: { id: "fake", name: "Fake agent" },
		agents: [{ id: "fake", name: "Fake agent", description: "A test double.", available: true, detail: "1.0" }],
		harness: "fake 1.0",
		models: [{ provider: "test", id: "m1", name: "Model 1", vision: true }],
		model: { provider: "test", id: "m1" },
		thinking: "medium",
		thinkingLevels: ["medium"],
		imageGen: false,
		busy,
		transcript: [],
		project: { workspaceId: project.workspaceId, projectId: project.id },
	};
}

/** Stands in for the local server's agent socket: the test sends what the server would. */
async function fakeAgent(page: Page, project: TestProject, busy: boolean): Promise<() => WebSocketRoute> {
	let socket: WebSocketRoute | null = null;
	await page.routeWebSocket(/\/ws$/, (ws) => {
		socket = ws;
		ws.onMessage(() => {});
		ws.send(JSON.stringify(stateMessage(project, busy)));
	});
	return () => {
		if (!socket) throw new Error("The studio hasn't connected to the agent socket yet");
		return socket;
	};
}

/** A dev server that never starts for real: the editor's start request is answered "running" at a fake URL. */
async function fakeDevServer(page: Page, url: string, html: string) {
	await page.route(/\/api\/workspaces\/[^/]+\/projects\/[^/]+\/dev(\/start)?$/, (route) =>
		route.fulfill({
			json: { state: "running", url, error: null, log: [] },
			headers: { "Access-Control-Allow-Origin": "*" },
		}),
	);
	await page.route(`${url}/**`, (route) => route.fulfill({ contentType: "text/html", body: html }));
}

/** Pretends the tab went to the background (or came back). */
const setHidden = (page: Page, hidden: boolean) =>
	page.evaluate((h) => {
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
		document.dispatchEvent(new Event("visibilitychange"));
	}, hidden);

test("Home's prompt makes a website by default, opens it and queues the prompt for the agent", async ({ page, api, serverUrl }) => {
	await prepare(page, serverUrl, true);
	// The test only needs the project and the editor, not `bun install` + `next dev`.
	await page.route(/\/dev\/start$/, (route) => route.abort());
	await page.goto("/");
	const prompt = page.getByTestId("home-prompt");
	// Ready to type on arrival, as a website.
	await expect(prompt).toBeFocused();
	await expect(page.getByRole("radio", { name: "Website" })).toHaveAttribute("aria-checked", "true");
	await expect(prompt).toHaveAttribute("placeholder", /^Describe a website/);
	// The suggestions follow the kind.
	await page.getByRole("radio", { name: "Instagram post" }).click();
	await expect(prompt).toHaveAttribute("placeholder", /^Describe an Instagram post/);
	await page.getByRole("radio", { name: "Website" }).click();

	const text = `${api.prefix} landing page for a bakery`;
	await prompt.fill(text);
	await prompt.press("Enter");
	await expect(page).toHaveURL(/\/p\/[a-z0-9-]+\/[a-z0-9-]+$/);
	const created = (await api.listProjects()).find((p) => p.name.toLowerCase().startsWith(api.prefix));
	if (!created) throw new Error("The prompt didn't create a project");
	try {
		expect(created.type).toBe("website");
		expect(page.url()).toContain(projectPath(created));
		// The website editor opened, and the prompt waits for the agent (none runs in the tests).
		await expect(page.getByTestId("dev-status")).toBeVisible();
		const pending = await page.evaluate((key) => sessionStorage.getItem(key), PENDING_PROMPT_KEY);
		expect(JSON.parse(pending ?? "null")).toEqual({ projectId: created.id, prompt: text });
	} finally {
		await page.request.delete(`${serverUrl}/api/workspaces/${created.workspaceId}/projects/${created.id}`, {
			headers: { Origin: new URL(page.url()).origin },
		});
	}
});

test("a run shows everywhere: the top-bar chip, the tab title and Building… on the project's card", async ({
	page,
	context,
	api,
	serverUrl,
}) => {
	const project = await api.createWebsite("Busy", "blank");
	await prepare(page, serverUrl, true, { agentSocket: true });
	await fakeDevServer(page, "http://127.0.0.1:4987", "<h1>Busy</h1>");
	const socket = await fakeAgent(page, project, true);
	await page.goto(projectPath(project));

	// The pill speaks of the preview; the chip of the agent.
	await expect(page.getByTestId("dev-status")).toHaveText("Preview live");
	const chip = page.getByTestId("agent-run");
	await expect(chip).toBeVisible();
	socket().send(JSON.stringify({ type: "tool_start", id: "t1", name: "code_edit_file", args: { path: "app/page.tsx" } }));
	await expect(chip).toContainText("Editing app/page.tsx");
	await expect(chip.getByTestId("agent-run-time")).toHaveText(/^\d+:\d\d$/);
	await expect(page).toHaveTitle(`● ${project.name} · Vermilion`);

	// Home, in another tab: the card says the project is being built.
	const home = await context.newPage();
	await prepare(home, serverUrl, true);
	await home.route(`${serverUrl}/api/status`, async (route) => {
		const response = await route.fetch();
		const status = await response.json();
		await route.fulfill({
			response,
			json: { ...status, busy: true, busyProjects: [{ workspaceId: project.workspaceId, projectId: project.id }] },
		});
	});
	await home.goto("/projects");
	const card = home.locator(`[data-testid="project-card"][data-project="${project.id}"]`);
	await expect(card.getByTestId("project-building")).toHaveText("Building…");
	await home.close();

	// The run ends while the editor is in the background: the title says so until the user comes back.
	await setHidden(page, true);
	socket().send(JSON.stringify({ type: "tool_end", id: "t1", name: "code_edit_file", isError: false, text: "Edited", images: [] }));
	socket().send(JSON.stringify({ type: "run_end", cost: 0, tokens: 0 }));
	socket().send(JSON.stringify({ ...stateMessage(project, false), transcript: undefined }));
	await expect(chip).toHaveCount(0);
	await expect(page).toHaveTitle(`✓ ${project.name} · Vermilion`);
	await setHidden(page, false);
	await expect(page).toHaveTitle(`${project.name} · Vermilion`);
});

test("the preview resizes on a viewport switch and reloads once for a burst of config changes", async ({ page, api, serverUrl }) => {
	const project = await api.createWebsite("Reloads", "blank");
	const devUrl = "http://127.0.0.1:4988";
	await prepare(page, serverUrl, true, { agentSocket: true });
	await fakeDevServer(page, devUrl, "<h1>Reloads</h1>");
	const socket = await fakeAgent(page, project, false);
	let loads = 0;
	page.on("framenavigated", (frame) => {
		if (frame.url().startsWith(devUrl)) loads++;
	});
	await page.goto(projectPath(project));
	await expect(page.frameLocator('iframe[title="Desktop preview"]').locator("h1")).toHaveText("Reloads");
	expect(loads).toBe(1);

	// Another device: the same page, resized (no reload).
	await page.getByRole("radio", { name: "Mobile" }).click();
	await expect(page.locator('iframe[title="Mobile preview"]')).toHaveCSS("width", "390px");
	await page.getByRole("radio", { name: "Desktop" }).click();
	await expect(page.locator('iframe[title="Desktop preview"]')).toHaveCSS("width", "1440px");
	expect(loads).toBe(1);

	// Three config changes in a row (an agent writing several files): one reload, after they settle.
	const ref = { workspaceId: project.workspaceId, projectId: project.id };
	for (const path of ["next.config.ts", "package.json", "tsconfig.json"]) {
		socket().send(
			JSON.stringify({
				type: "project_event",
				project: ref,
				event: { kind: "files", added: [], changed: [path], removed: [], by: "agent" },
			}),
		);
		await page.waitForTimeout(200);
	}
	await expect.poll(() => loads, { timeout: 10_000 }).toBe(2);
	await page.waitForTimeout(2000);
	expect(loads).toBe(2);
	// The new page replaced the old one: one frame again.
	await expect(page.locator(".site-iframe")).toHaveCount(1);
});
