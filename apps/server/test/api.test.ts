import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "@design-studio/code-projects";
import { createSkillLibrary } from "@design-studio/design-tools/server";
import { createProjectFile } from "@design-studio/document";
import { PROTOCOL_VERSION, type StateMessage } from "@design-studio/protocol";
import {
	ApiError,
	DevServer,
	FileContent,
	FileList,
	MAX_IMAGE_BYTES,
	MediaFile,
	PageList,
	Project,
	ProjectFile,
	ProjectList,
	RecentList,
	ScreenFlow,
	ServerStatus,
	Workspace,
	WorkspaceList,
} from "@design-studio/workspace";
import { createWorkspaceStore } from "@design-studio/workspace/server";
import { createApiHandler, statusFromState } from "../src/lib/api.ts";
import { createPublisher } from "../src/lib/publish.ts";
import { createPublishConfigStore } from "../src/lib/user-config.ts";

const ORIGIN = "http://localhost:3001";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const RENDERER_OK = { state: "ok", downloadedMb: null, error: null } as const;
const STATUS: ServerStatus = {
	agent: { id: "omp", name: "omp" },
	harness: "omp 1.0",
	model: "Model 1",
	busy: true,
	busyProjects: [{ workspaceId: "my-workspace", projectId: "site" }],
	renderer: RENDERER_OK,
	workspacesRoot: "/x",
};

describe("api routes", () => {
	let root: string;
	let api: (req: Request) => Promise<Response>;
	const logged: string[] = [];
	let installs = 0;

	// Dev servers are tiny Bun HTTP servers, installs only create node_modules: no real `next` in unit tests.
	const code = createCodeProjects({
		portRange: [4660, 4679],
		installCommand: [process.execPath, "-e", "require('node:fs').mkdirSync('node_modules')"],
		devCommand: (port) => [
			process.execPath,
			"-e",
			`Bun.serve({ port: ${port}, hostname: "127.0.0.1", fetch: () => new Response("site") })`,
		],
	});

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), "vermilion-api-"));
		logged.length = 0;
		api = createApiHandler({
			store: createWorkspaceStore({ root, warn: () => {}, scaffold: code.scaffold }),
			code,
			status: () => STATUS,
			installRenderer: () => {
				installs++;
				return { state: "installing", downloadedMb: 12, error: null };
			},
			publish: createPublisher({ settings: createPublishConfigStore(path.join(root, "publish.json")), log: () => {} }),
			skills: createSkillLibrary(),
			isAllowedOrigin: (origin) => origin === ORIGIN,
			log: (line) => logged.push(line),
		});
	});
	afterEach(async () => {
		await code.dev.stopAll();
		await rm(root, { recursive: true, force: true });
	});

	function call(method: string, route: string, body?: unknown, headers: Record<string, string> = {}) {
		const init: RequestInit = { method, headers: { Origin: ORIGIN, ...headers } };
		if (body instanceof Uint8Array) init.body = body;
		else if (body !== undefined) {
			init.body = JSON.stringify(body);
			init.headers = { ...init.headers, "Content-Type": "application/json" };
		}
		return api(new Request(`http://localhost:4317${route}`, init));
	}

	async function error(res: Response, status: number, code: ApiError["code"]) {
		expect(res.status).toBe(status);
		expect(ApiError.parse(await res.json()).code).toBe(code);
	}

	test("refuses other origins and requests without one; echoes the studio origin", async () => {
		const evil = await api(new Request("http://localhost:4317/api/workspaces", { headers: { Origin: "https://evil.example" } }));
		await error(evil, 403, "forbidden");
		expect(evil.headers.get("access-control-allow-origin")).toBeNull();
		expect(evil.headers.get("vary")).toContain("Origin");
		await error(await api(new Request("http://localhost:4317/api/workspaces")), 403, "forbidden");

		const ok = await call("GET", "/api/workspaces");
		expect(ok.status).toBe(200);
		expect(ok.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(ok.headers.get("vary")).toContain("Origin");
	});

	test("answers preflights for allowed origins only", async () => {
		const preflight = await call("OPTIONS", "/api/workspaces/x/projects/y/document", undefined, {
			"Access-Control-Request-Method": "PUT",
			"Access-Control-Request-Headers": "content-type",
		});
		expect(preflight.status).toBe(204);
		expect(preflight.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(preflight.headers.get("access-control-allow-methods")).toContain("PUT");
		expect(preflight.headers.get("access-control-allow-headers")).toBe("Content-Type, Range");
		const bad = await api(
			new Request("http://localhost:4317/api/workspaces", { method: "OPTIONS", headers: { Origin: "http://evil.test" } }),
		);
		expect(bad.status).toBe(403);
	});

	test("workspaces and projects through the whole contract", async () => {
		const list = WorkspaceList.parse(await (await call("GET", "/api/workspaces")).json());
		const ws = list.workspaces[0];
		if (!ws) throw new Error("no workspace");
		expect(ws.id).toBe("my-workspace");

		const created = await call("POST", "/api/workspaces", { name: "Studio" });
		expect(created.status).toBe(201);
		expect(Workspace.parse(await created.json()).id).toBe("studio");
		expect(Workspace.parse(await (await call("PATCH", "/api/workspaces/studio", { name: "Studio 2" })).json()).name).toBe("Studio 2");
		expect(Workspace.parse(await (await call("POST", "/api/workspaces/studio/open")).json()).current).toBe(true);

		const base = `/api/workspaces/${ws.id}/projects`;
		const p = Project.parse(await (await call("POST", base, { name: "Hero", type: "canvas", size: { width: 1200, height: 628 } })).json());
		expect(p).toMatchObject({ id: "hero", size: { width: 1200, height: 628 } });
		expect(ProjectList.parse(await (await call("GET", base)).json()).projects.map((x) => x.id)).toEqual(["hero"]);
		expect(Project.parse(await (await call("GET", `${base}/hero`)).json()).name).toBe("Hero");
		expect(Project.parse(await (await call("PATCH", `${base}/hero`, { name: "Hero banner" })).json()).name).toBe("Hero banner");

		const doc = ProjectFile.parse(await (await call("GET", `${base}/hero/document`)).json());
		const saved = Project.parse(await (await call("PUT", `${base}/hero/document`, { document: doc, baseUpdatedAt: p.updatedAt })).json());
		await error(await call("PUT", `${base}/hero/document`, { document: doc, baseUpdatedAt: p.updatedAt }), 409, "conflict");

		await error(await call("GET", `${base}/hero/thumbnail`), 404, "not_found");
		expect(Project.parse(await (await call("PUT", `${base}/hero/thumbnail`, PNG)).json()).thumbnailVersion).toBe(1);
		const png = await call("GET", `${base}/hero/thumbnail`);
		expect(png.headers.get("content-type")).toBe("image/png");
		expect(png.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(new Uint8Array(await png.arrayBuffer())).toEqual(PNG);

		const copy = await call("POST", `${base}/hero/duplicate`);
		expect(copy.status).toBe(201);
		expect(Project.parse(await copy.json()).id).toBe("hero-banner-copy");
		expect(await (await call("DELETE", `${base}/hero-banner-copy`)).json()).toEqual({ ok: true });
		await error(await call("GET", `${base}/hero-banner-copy`), 404, "not_found");

		const recent = RecentList.parse(await (await call("GET", "/api/recent")).json()).recent;
		expect(recent.map((r) => [r.project.id, r.project.updatedAt])).toEqual([["hero", saved.updatedAt]]);
		expect(ServerStatus.parse(await (await call("GET", "/api/status")).json())).toEqual(STATUS);
	});

	test("lists the skill library", async () => {
		const body: unknown = await (await call("GET", "/api/library")).json();
		expect(body).toMatchObject({
			skills: expect.arrayContaining([expect.objectContaining({ id: "pinned-scroll-story", category: "scroll" })]),
		});
	});

	test("starts installing the preview browser on request", async () => {
		await error(await call("GET", "/api/renderer/install"), 405, "invalid");
		const before = installs;
		expect(await (await call("POST", "/api/renderer/install")).json()).toEqual({ state: "installing", downloadedMb: 12, error: null });
		expect(installs).toBe(before + 1);
	});

	test("rejects invalid bodies, oversized bodies, unknown routes and wrong methods", async () => {
		await error(await call("POST", "/api/workspaces", { name: "" }), 400, "invalid");
		await error(
			await api(new Request("http://localhost:4317/api/workspaces", { method: "POST", headers: { Origin: ORIGIN }, body: "{nope" })),
			400,
			"invalid",
		);
		await error(await call("POST", "/api/workspaces", { name: "x".repeat(70 * 1024) }), 413, "too_large");
		await error(
			await call("PUT", "/api/workspaces/my-workspace/projects/a/document", { document: createProjectFile("<div></div>") }),
			400,
			"invalid",
		);
		await error(await call("GET", "/api/nothing"), 404, "not_found");
		await error(await call("GET", "/api/workspaces/my-workspace/projects/a/b/c"), 404, "not_found");
		await error(await call("GET", "/api/workspaces/my-workspace/projects/..%2F..%2Fx"), 400, "invalid");
		await error(await call("GET", "/api/workspaces/%E0%A4%A"), 400, "invalid");
		const wrong = await call("DELETE", "/api/workspaces");
		await error(wrong, 405, "invalid");
		expect(wrong.headers.get("allow")).toBe("GET, POST, OPTIONS");
		await error(await call("PUT", "/api/workspaces/my-workspace/projects/missing/thumbnail", PNG), 404, "not_found");
		expect(logged).toEqual([]);
	});

	test("status shows the model by its display name", () => {
		const state: StateMessage = {
			type: "state",
			protocol: PROTOCOL_VERSION,
			agent: { id: "omp", name: "omp" },
			agents: [],
			harness: "omp 19.4.1",
			models: [{ provider: "anthropic", id: "claude-opus-5-5", name: "Claude Opus 5.5", vision: true }],
			model: { provider: "anthropic", id: "claude-opus-5-5" },
			thinking: "high",
			thinkingLevels: [],
			imageGen: true,
			busy: true,
		};
		const extras = { busyProjects: [{ workspaceId: "ws", projectId: "site" }], renderer: RENDERER_OK };
		expect(statusFromState(state, "/home/me/Vermilion", extras)).toEqual({
			agent: { id: "omp", name: "omp" },
			harness: "omp 19.4.1",
			model: "Claude Opus 5.5",
			busy: true,
			busyProjects: [{ workspaceId: "ws", projectId: "site" }],
			renderer: RENDERER_OK,
			workspacesRoot: "/home/me/Vermilion",
		});
		expect(statusFromState({ ...state, agent: null, model: null, harness: "" }, "/r", extras).model).toBeNull();
	});

	test("website projects: files, pages and the dev server", async () => {
		const base = "/api/workspaces/my-workspace/projects";
		const created = await call("POST", base, { name: "Launch", type: "website", template: "landing" });
		expect(created.status).toBe(201);
		const site = Project.parse(await created.json());
		expect(site).toMatchObject({ id: "launch", type: "website", size: null });
		const p = `${base}/launch`;

		const files = FileList.parse(await (await call("GET", `${p}/files`)).json()).files.map((f) => f.path);
		expect(files).toContain("components/hero.tsx");
		expect(files).not.toContain("project.json");
		expect(PageList.parse(await (await call("GET", `${p}/pages`)).json()).pages).toEqual([
			{ route: "/", file: "app/page.tsx" },
			{ route: "/pricing", file: "app/pricing/page.tsx" },
		]);

		const read = FileContent.parse(await (await call("GET", `${p}/files/content?path=${encodeURIComponent("lib/site.ts")}`)).json());
		expect(read.content).toContain('name: "Launch"');
		const write = await call("PUT", `${p}/files/content`, {
			path: "lib/site.ts",
			content: "export const x = 1;\n",
			baseUpdatedAt: read.updatedAt,
		});
		const written = FileContent.parse(await write.json());
		expect(await readFile(path.join(root, "My workspace", "launch", "lib", "site.ts"), "utf8")).toBe("export const x = 1;\n");
		await error(
			await call("PUT", `${p}/files/content`, { path: "lib/site.ts", content: "stale", baseUpdatedAt: read.updatedAt }),
			409,
			"conflict",
		);
		expect(FileContent.parse(await (await call("GET", `${p}/files/content?path=lib/site.ts`)).json())).toEqual(written);
		// Code edits count as editing the project.
		expect(Date.parse(Project.parse(await (await call("GET", p)).json()).updatedAt)).toBeGreaterThan(Date.parse(site.updatedAt));

		await error(await call("GET", `${p}/files/content?path=../../secret`), 400, "invalid");
		await error(await call("GET", `${p}/files/content?path=C:/Windows/win.ini`), 400, "invalid");
		await error(await call("PUT", `${p}/files/content`, { path: "/etc/x", content: "", baseUpdatedAt: null }), 400, "invalid");
		await error(await call("GET", `${p}/files/content`), 400, "invalid");
		await error(await call("GET", `${p}/files/content?path=missing.ts`), 404, "not_found");
		await error(await call("DELETE", `${p}/files/content`), 405, "invalid");
		await error(await call("GET", `${p}/files/other`), 404, "not_found");

		expect(DevServer.parse(await (await call("GET", `${p}/dev`)).json()).state).toBe("stopped");
		const started = DevServer.parse(await (await call("POST", `${p}/dev/start`)).json());
		expect(started.state).toBe("running");
		expect(await (await fetch(started.url ?? "")).text()).toBe("site");
		expect(DevServer.parse(await (await call("GET", `${p}/dev`)).json()).url).toBe(started.url);
		expect(Project.parse(await (await call("GET", p)).json()).openedAt).not.toBeNull();
		await error(await call("GET", `${p}/dev/start`), 405, "invalid");
		expect(DevServer.parse(await (await call("POST", `${p}/dev/stop`)).json()).state).toBe("stopped");

		// Deleting a website stops its dev server first.
		await call("POST", `${p}/dev/start`);
		expect(await (await call("DELETE", p)).json()).toEqual({ ok: true });
		expect(code.dev.status(path.join(root, "My workspace", "launch")).state).toBe("stopped");

		// Canvas projects have no code routes.
		await call("POST", base, { name: "Poster", type: "canvas" });
		for (const route of ["files", "files/content?path=a.ts", "pages", "flow", "dev"])
			await error(await call("GET", `${base}/poster/${route}`), 400, "invalid");
		await error(await call("POST", `${base}/poster/dev/start`), 400, "invalid");
		await error(await call("GET", `${base}/missing/pages`), 404, "not_found");
		expect(logged).toEqual([]);
	});

	test("website media: uploads into public/, lists, and serves raw bytes with byte ranges", async () => {
		const base = "/api/workspaces/my-workspace/projects";
		await call("POST", base, { name: "Launch", type: "website", template: "blank" });
		const p = `${base}/launch`;
		const mp4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom"), 0, 0, 2, 0, ...new TextEncoder().encode("isommp41")]);

		const uploaded = await call("POST", `${p}/media?name=${encodeURIComponent("Hero Loop.mp4")}`, mp4, { "Content-Type": "video/mp4" });
		expect(uploaded.status).toBe(201);
		expect(MediaFile.parse(await uploaded.json())).toEqual({
			path: "public/videos/hero-loop.mp4",
			url: "/videos/hero-loop.mp4",
			kind: "video",
			type: "video/mp4",
			bytes: 24,
			width: null,
			height: null,
		});
		const again = MediaFile.parse(await (await call("POST", `${p}/media?name=hero-loop.mp4`, mp4, { "Content-Type": "video/mp4" })).json());
		expect(again.path).toBe("public/videos/hero-loop-2.mp4");
		expect(
			MediaFile.array()
				.parse(await (await call("GET", `${p}/media`)).json())
				.map((m) => m.path),
		).toEqual(["public/videos/hero-loop-2.mp4", "public/videos/hero-loop.mp4"]);
		await error(await call("POST", `${p}/media?name=x.mp4`, mp4, { "Content-Type": "application/zip" }), 400, "invalid");
		await error(await call("POST", `${p}/media?name=x.png`, mp4, { "Content-Type": "image/png" }), 400, "invalid");
		await error(await call("POST", `${p}/media`, mp4, { "Content-Type": "video/mp4" }), 400, "invalid");
		const huge = new Uint8Array(MAX_IMAGE_BYTES + 1);
		huge.set(PNG);
		await error(await call("POST", `${p}/media?name=big.png`, huge, { "Content-Type": "image/png" }), 413, "too_large");

		const raw = `${p}/raw?path=${encodeURIComponent("public/videos/hero-loop.mp4")}`;
		const whole = await call("GET", raw);
		expect(whole.status).toBe(200);
		expect(whole.headers.get("content-type")).toBe("video/mp4");
		expect(whole.headers.get("accept-ranges")).toBe("bytes");
		expect(whole.headers.get("access-control-allow-origin")).toBe(ORIGIN);
		expect(new Uint8Array(await whole.arrayBuffer())).toEqual(mp4);
		const part = await call("GET", raw, undefined, { Range: "bytes=4-11" });
		expect(part.status).toBe(206);
		expect(part.headers.get("content-range")).toBe("bytes 4-11/24");
		expect(await part.text()).toBe("ftypisom");
		const tail = await call("GET", raw, undefined, { Range: "bytes=-8" });
		expect([tail.status, tail.headers.get("content-range"), await tail.text()]).toEqual([206, "bytes 16-23/24", "isommp41"]);
		expect((await call("GET", raw, undefined, { Range: "bytes=20-" })).headers.get("content-range")).toBe("bytes 20-23/24");
		const beyond = await call("GET", raw, undefined, { Range: "bytes=24-" });
		expect([beyond.status, beyond.headers.get("content-range")]).toEqual([416, "bytes */24"]);
		expect((await call("GET", `${p}/raw?path=app/page.tsx`)).headers.get("content-type")).toBe("text/plain; charset=utf-8");
		await error(await call("GET", `${p}/raw?path=.vermilion/dev.json`), 400, "invalid");
		await error(await call("GET", `${p}/raw?path=../../secret`), 400, "invalid");
		await error(await call("GET", `${p}/raw?path=public/none.mp4`), 404, "not_found");
		await error(await call("GET", `${p}/raw`), 400, "invalid");
		await error(await call("PUT", `${p}/media`), 405, "invalid");

		await call("POST", base, { name: "Poster", type: "canvas" });
		for (const route of ["media", "raw?path=a.png"]) await error(await call("GET", `${base}/poster/${route}`), 400, "invalid");
		await error(await call("POST", `${base}/poster/media?name=a.mp4`, mp4, { "Content-Type": "video/mp4" }), 400, "invalid");
		expect(logged).toEqual([]);
	});

	test("app projects: scaffolded from their template, with code routes, a screen flow and a dev server", async () => {
		const base = "/api/workspaces/my-workspace/projects";
		const created = await call("POST", base, { name: "Ops", type: "app", template: "dashboard" });
		expect(created.status).toBe(201);
		expect(Project.parse(await created.json())).toMatchObject({ id: "ops", type: "app", size: null });
		await error(await call("POST", base, { name: "Bad", type: "app", template: "landing" }), 400, "invalid");
		const p = `${base}/ops`;

		expect(FileList.parse(await (await call("GET", `${p}/files`)).json()).files.map((f) => f.path)).toContain("lib/store.ts");
		const read = FileContent.parse(await (await call("GET", `${p}/files/content?path=lib/app.ts`)).json());
		expect(read.content).toContain('name: "Ops"');
		expect(
			(await call("PUT", `${p}/files/content`, { path: "lib/app.ts", content: read.content, baseUpdatedAt: read.updatedAt })).status,
		).toBe(200);
		expect(PageList.parse(await (await call("GET", `${p}/pages`)).json()).pages.map((page) => page.route)).toEqual([
			"/",
			"/customers",
			"/customers/[id]",
			"/orders",
			"/settings",
		]);

		const flow = ScreenFlow.parse(await (await call("GET", `${p}/flow`)).json());
		expect(flow.screens.map((s) => [s.route, s.title])).toEqual([
			["/", "Overview"],
			["/customers", "Customers"],
			["/customers/[id]", null],
			["/orders", "Orders"],
			["/settings", "Settings"],
		]);
		expect(flow.links).toContainEqual(expect.objectContaining({ from: "/customers", to: "/customers/[id]" }));
		expect(flow.links).toContainEqual(expect.objectContaining({ from: "/settings", to: "/", label: "Overview" }));
		await error(await call("POST", `${p}/flow`), 405, "invalid");

		const started = DevServer.parse(await (await call("POST", `${p}/dev/start`)).json());
		expect(started.state).toBe("running");
		expect(await (await fetch(started.url ?? "")).text()).toBe("site");
		// Deleting an app stops its dev server first.
		expect(await (await call("DELETE", p)).json()).toEqual({ ok: true });
		expect(code.dev.status(path.join(root, "My workspace", "ops")).state).toBe("stopped");
		expect(logged).toEqual([]);
	});
});
