import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectFile } from "@design-studio/document";
import { PROTOCOL_VERSION, type StateMessage } from "@design-studio/protocol";
import { ApiError, Project, ProjectFile, ProjectList, RecentList, ServerStatus, Workspace, WorkspaceList } from "@design-studio/workspace";
import { createWorkspaceStore } from "@design-studio/workspace/server";
import { createApiHandler, statusFromState } from "../src/lib/api.ts";

const ORIGIN = "http://localhost:3001";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const STATUS: ServerStatus = { agent: { id: "omp", name: "omp" }, harness: "omp 1.0", model: "Model 1", busy: false, workspacesRoot: "/x" };

describe("api routes", () => {
	let root: string;
	let api: (req: Request) => Promise<Response>;
	const logged: string[] = [];

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), "vermilion-api-"));
		logged.length = 0;
		api = createApiHandler({
			store: createWorkspaceStore({ root, warn: () => {} }),
			status: () => STATUS,
			isAllowedOrigin: (origin) => origin === ORIGIN,
			log: (line) => logged.push(line),
		});
	});
	afterEach(async () => {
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
		expect(preflight.headers.get("access-control-allow-headers")).toBe("Content-Type");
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
		expect(statusFromState(state, "/home/me/Vermilion")).toEqual({
			agent: { id: "omp", name: "omp" },
			harness: "omp 19.4.1",
			model: "Claude Opus 5.5",
			busy: true,
			workspacesRoot: "/home/me/Vermilion",
		});
		expect(statusFromState({ ...state, agent: null, model: null, harness: "" }, "/r").model).toBeNull();
	});
});
