import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "@design-studio/code-projects";
import { readDeployRecord } from "@design-studio/deploy";
import { createFakeVercel, FAKE_TOKEN, type FakeVercel } from "@design-studio/deploy/testing";
import { createSkillLibrary } from "@design-studio/design-tools/server";
import { ApiError, Project, PublishConnection, PublishStatus, type ServerStatus, Workspace } from "@design-studio/workspace";
import { createWorkspaceStore } from "@design-studio/workspace/server";
import { createApiHandler } from "../src/lib/api.ts";
import { createPublisher } from "../src/lib/publish.ts";
import { createPublishConfigStore } from "../src/lib/user-config.ts";

const ORIGIN = "http://localhost:3001";
const STATUS: ServerStatus = {
	agent: null,
	harness: "",
	model: null,
	busy: false,
	busyProjects: [],
	renderer: { state: "ok", downloadedMb: null, error: null },
	workspacesRoot: "/x",
};

describe("publish routes", () => {
	let root: string;
	let fake: FakeVercel;
	let api: (req: Request) => Promise<Response>;
	let checks: string[];
	const code = createCodeProjects({ portRange: [4680, 4689] });

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), "vermilion-publish-"));
		fake = createFakeVercel({ buildPolls: 2 });
		checks = [];
		const publish = createPublisher({
			settings: createPublishConfigStore(path.join(root, "settings", "publish.json")),
			apiUrl: "https://vercel.test",
			fetch: fake.fetch,
			pollMs: 1,
			filesFreshMs: 0,
			check: async (dir) => {
				checks.push(dir);
				return "TypeScript: 1 error:\napp/page.tsx(1,1): error TS1005";
			},
			log: (line) => {
				if (line.includes("failed")) console.error(line);
			},
		});
		api = createApiHandler({
			store: createWorkspaceStore({ root: path.join(root, "home"), warn: () => {}, scaffold: code.scaffold }),
			code,
			status: () => STATUS,
			installRenderer: () => STATUS.renderer,
			publish,
			skills: createSkillLibrary(),
			isAllowedOrigin: (origin) => origin === ORIGIN,
		});
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	function call(method: string, route: string, body?: unknown) {
		const init: RequestInit = { method, headers: { Origin: ORIGIN } };
		if (body !== undefined) {
			init.body = JSON.stringify(body);
			init.headers = { Origin: ORIGIN, "Content-Type": "application/json" };
		}
		return api(new Request(`http://localhost:4317/api${route}`, init));
	}

	async function website(): Promise<{ base: string; dir: string }> {
		const res = await call("POST", "/workspaces/my-workspace/projects", { name: "Launch", type: "website", template: "blank" });
		const project = Project.parse(await res.json());
		const workspace = Workspace.parse(await (await call("PATCH", "/workspaces/my-workspace", { name: "My workspace" })).json());
		return { base: `/workspaces/my-workspace/projects/${project.id}/publish`, dir: path.join(workspace.path, project.id) };
	}

	async function until(base: string, done: (s: PublishStatus) => boolean): Promise<PublishStatus> {
		let status: PublishStatus | null = null;
		for (let i = 0; i < 500; i++) {
			status = PublishStatus.parse(await (await call("GET", base)).json());
			if (done(status)) return status;
			await Bun.sleep(5);
		}
		throw new Error(`The publish didn't settle: ${JSON.stringify({ ...status, log: undefined })}`);
	}

	test("the token is checked, saved on this computer and never sent back", async () => {
		expect(PublishConnection.parse(await (await call("GET", "/publish/vercel")).json())).toEqual({ set: false, user: null, team: null });

		const bad = await call("PUT", "/publish/vercel", { token: "not-a-token" });
		expect(bad.status).toBe(400);
		const error = ApiError.parse(await bad.json());
		expect(error.error).toContain("didn't accept the token");
		expect(error.error).not.toContain("not-a-token");

		const ok = await call("PUT", "/publish/vercel", { token: FAKE_TOKEN, teamId: "team_fake" });
		const text = await ok.text();
		expect(text).not.toContain(FAKE_TOKEN);
		expect(PublishConnection.parse(JSON.parse(text))).toEqual({ set: true, user: "Ada Lovelace", team: "Analytical Engines" });
		expect(await (await call("GET", "/publish/vercel")).text()).not.toContain(FAKE_TOKEN);
		expect(await readFile(path.join(root, "settings", "publish.json"), "utf8")).toContain(FAKE_TOKEN);

		expect(PublishConnection.parse(await (await call("DELETE", "/publish/vercel")).json()).set).toBe(false);
		expect(await readFile(path.join(root, "settings", "publish.json"), "utf8")).not.toContain(FAKE_TOKEN);
	});

	test("publishes a website, remembers its site and tells when the project changed since", async () => {
		const { base, dir } = await website();
		await writeFile(path.join(dir, ".env.local"), "SECRET=1");
		const idle = PublishStatus.parse(await (await call("GET", base)).json());
		expect(idle).toMatchObject({ state: "idle", url: null, changed: true });
		expect(idle.name).toMatch(/^launch-[0-9a-f]{6}$/);
		expect(idle.files?.count).toBeGreaterThan(3);

		const refused = await call("POST", base);
		expect(refused.status).toBe(400);
		expect(ApiError.parse(await refused.json()).error).toContain("Connect Vercel first");

		await call("PUT", "/publish/vercel", { token: FAKE_TOKEN });
		const started = PublishStatus.parse(await (await call("POST", base)).json());
		expect(["checking", "uploading", "building"]).toContain(started.state);
		expect((await call("POST", base)).status).toBe(409);

		const live = await until(base, (s) => s.state === "ready");
		expect(live.url).toBe(`https://${idle.name}.vercel.app`);
		expect(live.changed).toBe(false);
		expect(live.publishedAt).not.toBeNull();
		expect(live.log).toContain("✓ Compiled successfully");
		expect(live.warnings.join("\n")).toContain("TypeScript: 1 error");
		expect(live.warnings.join("\n")).toContain(".env.local wasn't uploaded");
		expect(checks).toEqual([dir]);
		expect(fake.deployments[0]?.files.some((f) => f.file.includes(".env"))).toBe(false);
		expect((await readDeployRecord(dir))?.projectId).toBe(fake.deployments[0]?.projectId ?? "");

		await writeFile(path.join(dir, "app", "page.tsx"), "export default function Page() { return null; }\n");
		expect(PublishStatus.parse(await (await call("GET", base)).json()).changed).toBe(true);

		// Publishing again updates the same Vercel project.
		await call("POST", base);
		await until(base, (s) => s.state === "ready" && !s.changed);
		expect(fake.deployments).toHaveLength(2);
		expect(fake.deployments[1]?.projectId).toBe(fake.deployments[0]?.projectId ?? "");
	});

	test("a failed build shows its error; cancelling goes back to where it was", async () => {
		const { base } = await website();
		await call("PUT", "/publish/vercel", { token: FAKE_TOKEN });
		fake.config.outcome = "ERROR";
		await call("POST", base);
		const failed = await until(base, (s) => s.state === "error");
		expect(failed.error?.code).toBe("build");
		expect(failed.error?.detail).toContain("Type error");
		expect(failed.url).toBeNull();

		fake.config.outcome = "READY";
		fake.config.buildPolls = 100_000;
		await call("POST", base);
		await until(base, (s) => s.state === "building");
		const canceled = PublishStatus.parse(await (await call("DELETE", base)).json());
		expect(canceled.state).toBe("idle");
		await until(base, () => fake.deployments[1]?.state === "CANCELED");
	});

	test("canvas projects can't be published", async () => {
		const res = await call("POST", "/workspaces/my-workspace/projects", { name: "Poster", type: "canvas" });
		const project = Project.parse(await res.json());
		expect((await call("GET", `/workspaces/my-workspace/projects/${project.id}/publish`)).status).toBe(400);
	});
});
