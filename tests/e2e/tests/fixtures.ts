import { readFileSync } from "node:fs";
import path from "node:path";
import { type APIRequestContext, type APIResponse, test as base, expect, type Page } from "@playwright/test";

/** The editable showcase projects, opened by the file tests and the screenshot script. */
export const EXAMPLES_DIR = path.join(import.meta.dirname, "../../../examples/designs");

/** Only localhost is reachable: fonts, images and the agent server are outside the tests. */
const isLocal = (url: string) => {
	const { protocol, hostname } = new URL(url);
	if (protocol === "data:" || protocol === "blob:") return true;
	return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
};

/** A project as the local server describes it (the fields the tests use). */
export interface TestProject {
	id: string;
	workspaceId: string;
	name: string;
	type: "canvas" | "website" | "app";
	size: { width: number; height: number } | null;
	updatedAt: string;
	thumbnailVersion: number;
}

/** A version 2 project file with one artboard. */
export function projectFile(artboardHtml: string, name: string) {
	return {
		format: "design-studio",
		version: 2,
		name,
		savedAt: new Date().toISOString(),
		pages: [{ id: "page-1", name: "Page 1", artboards: [{ id: "artboard-1", html: artboardHtml }] }],
	};
}

/** The artboard HTML of a showcase design (version 1 files: one artboard string). */
export function exampleArtboard(file: string): string {
	const project: unknown = JSON.parse(readFileSync(path.join(EXAMPLES_DIR, file), "utf8"));
	const html = typeof project === "object" && project !== null && "artboard" in project ? project.artboard : null;
	if (typeof html !== "string") throw new Error(`${file} has no artboard HTML`);
	return html;
}

/**
 * The local server's workspace API, as the studio would call it. Every project a test creates (here or through the
 * UI) carries the test's unique `prefix` in its name and is deleted when the test ends, so the suite can run against
 * a server that holds the user's real workspace.
 */
export class WorkspaceApi {
	constructor(
		private readonly request: APIRequestContext,
		readonly serverUrl: string,
		/** Unique per test: names of the projects it creates start with it. */
		readonly prefix: string,
	) {}

	private async json<T>(res: APIResponse): Promise<T> {
		if (!res.ok()) throw new Error(`${res.url()} answered ${res.status()}: ${await res.text()}`);
		return (await res.json()) as T;
	}

	async currentWorkspace(): Promise<{ id: string; name: string; path: string }> {
		const { workspaces } = await this.json<{ workspaces: { id: string; name: string; path: string; current: boolean }[] }>(
			await this.request.get(`${this.serverUrl}/api/workspaces`),
		);
		const current = workspaces.find((w) => w.current) ?? workspaces[0];
		if (!current) throw new Error("The server has no workspace");
		return current;
	}

	async listProjects(): Promise<TestProject[]> {
		const ws = await this.currentWorkspace();
		const { projects } = await this.json<{ projects: TestProject[] }>(
			await this.request.get(`${this.serverUrl}/api/workspaces/${ws.id}/projects`),
		);
		return projects;
	}

	/** Creates a canvas project named `<prefix> <name>`, from a document or an empty artboard of `size`. */
	async createProject(name: string, options: { document?: unknown; size?: { width: number; height: number } } = {}): Promise<TestProject> {
		const ws = await this.currentWorkspace();
		return this.json<TestProject>(
			await this.request.post(`${this.serverUrl}/api/workspaces/${ws.id}/projects`, {
				data: { name: `${this.prefix} ${name}`, type: "canvas", ...options },
			}),
		);
	}

	/** Creates a website project named `<prefix> <name>` from a template (Next.js; its dev server starts when opened). */
	async createWebsite(name: string, template: "landing" | "blank"): Promise<TestProject> {
		const ws = await this.currentWorkspace();
		return this.json<TestProject>(
			await this.request.post(`${this.serverUrl}/api/workspaces/${ws.id}/projects`, {
				data: { name: `${this.prefix} ${name}`, type: "website", template },
			}),
		);
	}

	/** Creates a web app project named `<prefix> <name>` from a template (Next.js; its dev server starts when opened). */
	async createApp(name: string, template: "dashboard" | "crm"): Promise<TestProject> {
		const ws = await this.currentWorkspace();
		return this.json<TestProject>(
			await this.request.post(`${this.serverUrl}/api/workspaces/${ws.id}/projects`, {
				data: { name: `${this.prefix} ${name}`, type: "app", template },
			}),
		);
	}

	/** A file of a website or web app project, as on disk. */
	async readFile(project: TestProject, path: string): Promise<string> {
		const url = `${this.serverUrl}/api/workspaces/${project.workspaceId}/projects/${project.id}/files/content?path=${encodeURIComponent(path)}`;
		return (await this.json<{ content: string }>(await this.request.get(url))).content;
	}

	/** Writes a text file of a website project, as the code panel would (no conflict check). */
	async writeFile(project: TestProject, path: string, content: string): Promise<void> {
		const url = `${this.serverUrl}/api/workspaces/${project.workspaceId}/projects/${project.id}/files/content`;
		await this.json(await this.request.put(url, { data: { path, content, baseUpdatedAt: null } }));
	}

	/** The project's folder on disk (the server runs on this machine). */
	async projectDir(project: TestProject): Promise<string> {
		const workspace = await this.currentWorkspace();
		return path.join(workspace.path, project.id);
	}

	async getProject(project: TestProject): Promise<TestProject> {
		return this.json<TestProject>(await this.request.get(`${this.serverUrl}/api/workspaces/${project.workspaceId}/projects/${project.id}`));
	}

	async getDocument(project: TestProject): Promise<{ pages: { artboards: { html: string }[] }[] }> {
		return this.json(await this.request.get(`${this.serverUrl}/api/workspaces/${project.workspaceId}/projects/${project.id}/document`));
	}

	/** Deletes every project of the current workspace whose name starts with this test's prefix. */
	async cleanUp(): Promise<void> {
		for (const p of await this.listProjects()) {
			if (!p.name.startsWith(this.prefix)) continue;
			const res = await this.request.delete(`${this.serverUrl}/api/workspaces/${p.workspaceId}/projects/${p.id}`);
			if (!res.ok() && res.status() !== 404) throw new Error(`Couldn't delete test project ${p.id}: ${res.status()}`);
		}
	}
}

export const projectPath = (project: TestProject) => `/p/${project.workspaceId}/${project.id}`;

interface StudioOptions {
	/** The local server the studio talks to (`?serverUrl` override, kept in sessionStorage). */
	serverUrl: string;
}

interface StudioFixtures {
	api: WorkspaceApi;
	/** A fresh canvas project made from the Nike React Gato showcase design, deleted after the test. */
	project: TestProject;
	/** The editor on `project`, onboarding already done, no page errors allowed. */
	studio: Page;
	/** The editor on `project` on a first launch: onboarding not done yet, so it opens over the studio. No page errors allowed. */
	firstRun: Page;
}

/**
 * Blocks everything outside localhost and, unless `agentSocket` (the website editor's live updates come over it), the
 * agent socket; points the studio at the test server.
 */
export async function prepare(page: Page, serverUrl: string, onboardingDone: boolean, { agentSocket = false } = {}) {
	await page.route(
		(url) => !isLocal(url.href),
		(route) => route.abort(),
	);
	// No agent in the tests; keep the studio from reaching one that happens to run.
	if (!agentSocket) await page.routeWebSocket(/\/ws$/, (ws) => ws.close());
	await page.addInitScript(
		([url, done]) => {
			sessionStorage.setItem("vermilion.serverUrl", url);
			if (done) localStorage.setItem("vermilion.onboarding", JSON.stringify({ version: 1, done: true }));
		},
		[serverUrl, onboardingDone] as const,
	);
}

/** Opens a project in the editor and waits for the engine to have loaded it. */
export async function openEditor(page: Page, project: TestProject) {
	await page.goto(projectPath(project));
	await expect(page.locator("#agentStatusBadge")).toBeEnabled({ timeout: 60_000 });
}

export const test = base.extend<StudioFixtures & StudioOptions>({
	serverUrl: [process.env.E2E_SERVER_URL || "http://localhost:4317", { option: true }],
	api: async ({ playwright, serverUrl, baseURL }, use, testInfo) => {
		const origin = new URL(baseURL ?? "http://localhost:3100").origin;
		// A fresh connection per call: long tests leave a kept-alive socket idle past the server's idle timeout, and the next
		// call on it fails with ECONNRESET.
		const request = await playwright.request.newContext({ extraHTTPHeaders: { Origin: origin, Connection: "close" } });
		const api = new WorkspaceApi(request, serverUrl, `e2e-${testInfo.workerIndex}-${Date.now().toString(36)}`);
		await use(api);
		await api.cleanUp();
		await request.dispose();
	},
	project: async ({ api }, use) => {
		const html = exampleArtboard("01-nike-react-gato.studio.json");
		await use(await api.createProject("Nike React Gato", { document: projectFile(html, "Nike React Gato") }));
	},
	studio: async ({ page, serverUrl, project }, use) => {
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		await prepare(page, serverUrl, true);
		await openEditor(page, project);
		await expect(page.locator("#layerTree .layer-row").first()).toBeVisible();
		await use(page);
		expect(errors, "page errors").toEqual([]);
	},
	firstRun: async ({ page, serverUrl, project }, use) => {
		const errors: string[] = [];
		page.on("pageerror", (err) => errors.push(err.message));
		await prepare(page, serverUrl, false);
		await openEditor(page, project);
		await use(page);
		expect(errors, "page errors").toEqual([]);
	},
});

export { expect };

/** Number of layers (including nested ones) on the artboard. */
export const layerCount = (page: Page, type?: string) =>
	page.locator(type ? `#artboard [data-type="${type}"]` : "#artboard [data-type]").count();

/** Current text of the code panel (a CodeMirror 5 editor). */
export const codePanelText = (page: Page) =>
	page.evaluate(() => {
		const host = document.querySelector("#codeBody .CodeMirror");
		const cm: unknown = host && "CodeMirror" in host ? host.CodeMirror : null;
		if (typeof cm !== "object" || cm === null || !("getValue" in cm) || typeof cm.getValue !== "function") {
			throw new Error("Code panel editor not found");
		}
		return String(cm.getValue());
	});
