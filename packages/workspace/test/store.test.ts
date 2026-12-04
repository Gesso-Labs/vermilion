import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createProjectFile, type ProjectFile } from "@design-studio/document";
import { MAX_THUMBNAIL_BYTES, Project, Workspace } from "../src/index.ts";
import { createWorkspaceStore, WorkspaceError, type WorkspaceStore } from "../src/server/index.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);

async function rejection(promise: Promise<unknown>): Promise<WorkspaceError> {
	try {
		await promise;
	} catch (err) {
		if (err instanceof WorkspaceError) return err;
		throw err;
	}
	throw new Error("expected the operation to fail");
}

describe("workspace store", () => {
	let root: string;
	let store: WorkspaceStore;
	let clock: number;
	const warnings: string[] = [];
	/** Each call is one second after the previous, so orderings by time are deterministic. */
	const tick = () => {
		clock += 1000;
		return new Date(clock);
	};

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), "vermilion-store-"));
		clock = Date.parse("2026-12-01T10:00:00.000Z");
		warnings.length = 0;
		store = createWorkspaceStore({ root, now: tick, warn: (m) => warnings.push(m) });
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	async function defaultWorkspace() {
		const [ws] = await store.listWorkspaces();
		if (!ws) throw new Error("no default workspace");
		return ws;
	}

	test("creates My workspace on first use, with its folder, marker and registry", async () => {
		const list = await store.listWorkspaces();
		expect(list).toHaveLength(1);
		const ws = Workspace.parse(list[0]);
		expect(ws).toMatchObject({ id: "my-workspace", name: "My workspace", current: true, path: path.join(root, "My workspace") });
		const marker = JSON.parse(await readFile(path.join(ws.path, ".vermilion", "workspace.json"), "utf8"));
		expect(marker).toEqual({ id: "my-workspace", name: "My workspace", createdAt: ws.createdAt });
		const registry = JSON.parse(await readFile(path.join(root, ".vermilion", "state.json"), "utf8"));
		expect(registry).toEqual({
			currentWorkspace: "my-workspace",
			workspaces: [{ id: "my-workspace", name: "My workspace", path: ws.path }],
		});
		// A second store on the same root sees the same workspace instead of creating another one.
		expect(await createWorkspaceStore({ root }).listWorkspaces()).toEqual(list);
	});

	test("creates, renames and opens workspaces; ids stay stable", async () => {
		await defaultWorkspace();
		const client = await store.createWorkspace({ name: "Client: Acme" });
		expect(client).toMatchObject({ id: "client-acme", name: "Client: Acme", current: false, path: path.join(root, "Client Acme") });
		const again = await store.createWorkspace({ name: "Client: Acme" });
		expect(again).toMatchObject({ id: "client-acme-2", path: path.join(root, "Client Acme 2") });

		const renamed = await store.renameWorkspace("client-acme", { name: "Acme Corp" });
		expect(renamed).toMatchObject({ id: "client-acme", name: "Acme Corp", path: client.path });
		const opened = await store.openWorkspace("client-acme");
		expect(opened.current).toBe(true);
		const list = await store.listWorkspaces();
		expect(list.map((w) => [w.id, w.name, w.current])).toEqual([
			["my-workspace", "My workspace", false],
			["client-acme", "Acme Corp", true],
			["client-acme-2", "Client: Acme", false],
		]);
		expect((await rejection(store.openWorkspace("nope"))).code).toBe("not_found");
	});

	test("rebuilds a broken registry from the workspace folders", async () => {
		await defaultWorkspace();
		await store.createWorkspace({ name: "Second" });
		await writeFile(path.join(root, ".vermilion", "state.json"), "{ broken");
		const list = await createWorkspaceStore({ root, warn: (m) => warnings.push(m) }).listWorkspaces();
		expect(list.map((w) => w.id).sort()).toEqual(["my-workspace", "second"]);
		expect(warnings.some((w) => w.includes("state.json"))).toBe(true);
	});

	test("project slugs are unique and safe for odd and unicode names", async () => {
		const ws = await defaultWorkspace();
		const create = (name: string) => store.createProject(ws.id, { name, type: "canvas" });
		expect((await create("Summer Sale")).id).toBe("summer-sale");
		expect((await create("Summer Sale")).id).toBe("summer-sale-2");
		expect((await create("summer   SALE!!")).id).toBe("summer-sale-3");
		expect((await create("Café Déjà Vu")).id).toBe("cafe-deja-vu");
		expect((await create("日本語のデザイン")).id).toBe("project");
		expect((await create("🎨")).id).toBe("project-2");
		expect((await create("../../etc/passwd")).id).toBe("etc-passwd");
		expect((await create("CON")).id).toBe("con-2");
		const long = await create("x".repeat(120));
		expect(long.id.length).toBeLessThanOrEqual(80);
		expect(long.name).toBe("x".repeat(120));
		const dirs = (await readdir(ws.path)).filter((d) => !d.startsWith("."));
		expect(dirs).toHaveLength(9);
	});

	test("lists projects last edited first and rejects traversal ids", async () => {
		const ws = await defaultWorkspace();
		const a = await store.createProject(ws.id, { name: "A", type: "canvas" });
		await store.createProject(ws.id, { name: "B", type: "canvas" });
		await store.saveDocument(ws.id, a.id, { document: createProjectFile('<div id="artboard"></div>'), baseUpdatedAt: a.updatedAt });
		const list = await store.listProjects(ws.id);
		expect(list.map((p) => p.id)).toEqual(["a", "b"]);
		for (const p of list) Project.parse(p);

		for (const bad of ["..", "../my-workspace", "..\\x", "a/b", "A", ".trash", "", "%2e%2e"]) {
			expect((await rejection(store.getProject(ws.id, bad))).code).toBe("invalid");
			expect((await rejection(store.listProjects(bad))).code).toBe("invalid");
		}
		expect((await rejection(store.getProject(ws.id, "missing"))).code).toBe("not_found");
		expect((await rejection(store.deleteProject(ws.id, ".."))).code).toBe("invalid");
		expect(await readdir(root)).toContain("My workspace");
	});

	test("creates a canvas document of the requested size, and keeps an imported one", async () => {
		const ws = await defaultWorkspace();
		const story = await store.createProject(ws.id, {
			name: 'Story "1"',
			type: "canvas",
			size: { width: 1080, height: 1920 },
			background: "#000",
		});
		expect(story.size).toEqual({ width: 1080, height: 1920 });
		const doc = await store.readDocument(ws.id, story.id);
		expect(doc.pages[0]?.artboards[0]?.html).toBe(
			'<div id="artboard" data-name="Story &quot;1&quot;" style="width: 1080px; height: 1920px; background-color: #000;"></div>',
		);

		const imported = createProjectFile('<div id="artboard" data-name="Old" style="width: 960px; height: 976px;"><p>hi</p></div>');
		const project = await store.createProject(ws.id, { name: "Imported", type: "canvas", document: imported });
		expect(project.size).toEqual({ width: 960, height: 976 });
		expect(await store.readDocument(ws.id, project.id)).toEqual(imported);
	});

	test("document round trip, opening marks recent, stale saves conflict", async () => {
		const ws = await defaultWorkspace();
		const created = await store.createProject(ws.id, { name: "Poster", type: "canvas" });
		expect(created.openedAt).toBeNull();
		const doc: ProjectFile = createProjectFile('<div id="artboard" style="width: 800px; height: 600px;"><span>v1</span></div>');

		const saved = await store.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: created.updatedAt });
		expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
		expect(saved.openedAt).toBe(saved.updatedAt);
		expect(saved.size).toEqual({ width: 800, height: 600 });
		expect(await store.readDocument(ws.id, created.id)).toEqual(doc);

		// A second tab still holding the creation time must not overwrite the newer save.
		const conflict = await rejection(store.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: created.updatedAt }));
		expect(conflict.code).toBe("conflict");
		// Rename and thumbnails leave updatedAt alone, so the editor's next save still matches.
		await store.renameProject(ws.id, created.id, { name: "Poster v2" });
		await store.writeThumbnail(ws.id, created.id, PNG);
		const next = await store.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: saved.updatedAt });
		expect(next.name).toBe("Poster v2");
		expect(next.id).toBe("poster");
		// Saves within the same millisecond still advance updatedAt.
		const frozen = createWorkspaceStore({ root, now: () => new Date(clock) });
		const a = await frozen.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: next.updatedAt });
		const b = await frozen.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: a.updatedAt });
		expect(Date.parse(b.updatedAt)).toBeGreaterThan(Date.parse(a.updatedAt));
		// null overwrites without a check.
		expect((await store.saveDocument(ws.id, created.id, { document: doc, baseUpdatedAt: null })).name).toBe("Poster v2");
	});

	test("recent lists opened projects across workspaces, newest first, at most 20", async () => {
		const ws = await defaultWorkspace();
		const other = await store.createWorkspace({ name: "Other" });
		const ids: string[] = [];
		for (let i = 0; i < 22; i++) ids.push((await store.createProject(ws.id, { name: `P${i}`, type: "canvas" })).id);
		const away = await store.createProject(other.id, { name: "Away", type: "canvas" });
		await store.createProject(ws.id, { name: "Never opened", type: "canvas" });
		for (const id of ids) await store.readDocument(ws.id, id);
		await store.readDocument(other.id, away.id);
		await store.readDocument(ws.id, ids[0] ?? "");

		const recent = await store.recent();
		expect(recent).toHaveLength(20);
		expect(recent.slice(0, 3).map((r) => [r.project.id, r.workspaceName])).toEqual([
			[ids[0], "My workspace"],
			["away", "Other"],
			[ids[21], "My workspace"],
		]);
		expect(recent.some((r) => r.project.name === "Never opened")).toBe(false);
	});

	test("duplicate copies the document and thumbnail; delete moves to .trash", async () => {
		const ws = await defaultWorkspace();
		const doc = createProjectFile('<div id="artboard" style="width: 10px; height: 20px;"><b>x</b></div>');
		const source = await store.createProject(ws.id, { name: "Logo", type: "canvas", document: doc });
		await store.writeThumbnail(ws.id, source.id, PNG);

		const copy = await store.duplicateProject(ws.id, source.id);
		expect(copy).toMatchObject({
			id: "logo-copy",
			name: "Logo copy",
			size: { width: 10, height: 20 },
			thumbnailVersion: 1,
			openedAt: null,
		});
		expect(await store.readDocument(ws.id, copy.id)).toEqual(doc);
		expect(await store.readThumbnail(ws.id, copy.id)).toEqual(PNG);
		expect((await store.duplicateProject(ws.id, source.id)).id).toBe("logo-copy-2");

		await store.deleteProject(ws.id, source.id);
		expect((await rejection(store.getProject(ws.id, source.id))).code).toBe("not_found");
		const trashed = await readdir(path.join(ws.path, ".trash"));
		expect(trashed).toHaveLength(1);
		expect(trashed[0]).toMatch(/^logo-\d{8}T\d{9}Z$/);
		expect((await stat(path.join(ws.path, ".trash", trashed[0] ?? "", "document.json"))).isFile()).toBe(true);
		expect((await store.listProjects(ws.id)).map((p) => p.id).sort()).toEqual(["logo-copy", "logo-copy-2"]);
		// The slug is free again.
		expect((await store.createProject(ws.id, { name: "Logo", type: "canvas" })).id).toBe("logo");
	});

	test("skips corrupt project folders with a warning", async () => {
		const ws = await defaultWorkspace();
		await store.createProject(ws.id, { name: "Good", type: "canvas" });
		await mkdir(path.join(ws.path, "broken"));
		await writeFile(path.join(ws.path, "broken", "project.json"), "{ nope");
		await mkdir(path.join(ws.path, "wrong-shape"));
		await writeFile(path.join(ws.path, "wrong-shape", "project.json"), JSON.stringify({ name: "", type: "spaceship" }));
		await mkdir(path.join(ws.path, "just-a-folder"));

		expect((await store.listProjects(ws.id)).map((p) => p.id)).toEqual(["good"]);
		expect(warnings.filter((w) => w.includes("broken") || w.includes("wrong-shape"))).toHaveLength(2);
		expect((await rejection(store.getProject(ws.id, "broken"))).code).toBe("internal");
		expect((await store.recent()).length).toBe(0);
	});

	test("validates thumbnails and bumps their version", async () => {
		const ws = await defaultWorkspace();
		const p = await store.createProject(ws.id, { name: "Card", type: "canvas" });
		expect((await rejection(store.readThumbnail(ws.id, p.id))).code).toBe("not_found");
		expect((await rejection(store.writeThumbnail(ws.id, p.id, new TextEncoder().encode("<svg/>")))).code).toBe("invalid");
		expect((await rejection(store.writeThumbnail(ws.id, p.id, new Uint8Array()))).code).toBe("invalid");
		const huge = new Uint8Array(MAX_THUMBNAIL_BYTES + 1);
		huge.set(PNG);
		expect((await rejection(store.writeThumbnail(ws.id, p.id, huge))).code).toBe("too_large");

		expect((await store.writeThumbnail(ws.id, p.id, PNG)).thumbnailVersion).toBe(1);
		expect((await store.writeThumbnail(ws.id, p.id, PNG)).thumbnailVersion).toBe(2);
		expect(await store.readThumbnail(ws.id, p.id)).toEqual(PNG);
		expect((await store.getProject(ws.id, p.id)).updatedAt).toBe(p.updatedAt);
	});

	test("website projects: scaffolded into their folder, duplicated without dependencies, touched by code edits", async () => {
		const ws = await defaultWorkspace();
		const scaffolded: { template: string; name: string }[] = [];
		const sites = createWorkspaceStore({
			root,
			now: tick,
			scaffold: async (dir, template, name) => {
				// The folder is empty when the template goes in.
				expect(await readdir(dir)).toEqual([]);
				scaffolded.push({ template, name });
				await mkdir(path.join(dir, "app"));
				await writeFile(path.join(dir, "app", "page.tsx"), `// ${name}`);
			},
		});
		const site = await sites.createProject(ws.id, { name: "Launch Site", type: "website", template: "landing" });
		expect(Project.parse(site)).toMatchObject({ id: "launch-site", type: "website", size: null, thumbnailVersion: 0, openedAt: null });
		expect(scaffolded).toEqual([{ template: "landing", name: "Launch Site" }]);
		const { dir, project } = await sites.projectFolder(ws.id, site.id);
		expect(dir).toBe(path.join(ws.path, "launch-site"));
		expect(project).toEqual(site);
		expect(await readFile(path.join(dir, "app", "page.tsx"), "utf8")).toBe("// Launch Site");
		expect((await rejection(sites.readDocument(ws.id, site.id))).code).toBe("not_found");
		expect(
			(await rejection(sites.saveDocument(ws.id, site.id, { document: createProjectFile("<div></div>"), baseUpdatedAt: null }))).code,
		).toBe("invalid");

		// A store without a scaffold can't make websites, and a failed scaffold leaves nothing behind.
		expect((await rejection(store.createProject(ws.id, { name: "No", type: "website", template: "blank" }))).code).toBe("internal");
		const failing = createWorkspaceStore({ root, scaffold: async () => Promise.reject(new WorkspaceError("invalid", "nope")) });
		expect((await rejection(failing.createProject(ws.id, { name: "Broken", type: "website", template: "blank" }))).code).toBe("invalid");
		expect((await readdir(ws.path)).filter((n) => !n.startsWith(".")).sort()).toEqual(["launch-site"]);

		const opened = await sites.touchProject(ws.id, site.id, "opened");
		expect(opened.updatedAt).toBe(site.updatedAt);
		expect(opened.openedAt).not.toBeNull();
		const edited = await sites.touchProject(ws.id, site.id);
		expect(Date.parse(edited.updatedAt)).toBeGreaterThan(Date.parse(site.updatedAt));
		expect(edited.openedAt).toBe(edited.updatedAt);

		for (const leftover of ["node_modules/next/index.js", ".next/cache/x", ".vermilion/dev.json"]) {
			await mkdir(path.dirname(path.join(dir, leftover)), { recursive: true });
			await writeFile(path.join(dir, leftover), "x");
		}
		await sites.writeThumbnail(ws.id, site.id, PNG);
		const copy = await sites.duplicateProject(ws.id, site.id);
		expect(copy).toMatchObject({ id: "launch-site-copy", name: "Launch Site copy", type: "website", thumbnailVersion: 1 });
		const copied = (await sites.projectFolder(ws.id, copy.id)).dir;
		expect((await readdir(copied)).sort()).toEqual(["app", "project.json", "thumbnail.png"]);
		expect(await readFile(path.join(copied, "app", "page.tsx"), "utf8")).toBe("// Launch Site");
		expect((await sites.getProject(ws.id, copy.id)).name).toBe("Launch Site copy");
	});

	test("app projects: scaffolded from their template like websites, duplicated as code", async () => {
		const ws = await defaultWorkspace();
		const scaffolded: { template: string; name: string }[] = [];
		const apps = createWorkspaceStore({
			root,
			now: tick,
			scaffold: async (dir, template, name) => {
				scaffolded.push({ template, name });
				await mkdir(path.join(dir, "lib", "data"), { recursive: true });
				await writeFile(path.join(dir, "lib", "data", "deals.json"), "[]");
			},
		});
		const crm = await apps.createProject(ws.id, { name: "Sales CRM", type: "app", template: "crm" });
		expect(Project.parse(crm)).toMatchObject({ id: "sales-crm", type: "app", size: null, thumbnailVersion: 0 });
		expect(scaffolded).toEqual([{ template: "crm", name: "Sales CRM" }]);
		expect((await rejection(store.createProject(ws.id, { name: "No", type: "app", template: "dashboard" }))).code).toBe("internal");
		expect(
			(await rejection(apps.saveDocument(ws.id, crm.id, { document: createProjectFile("<div></div>"), baseUpdatedAt: null }))).code,
		).toBe("invalid");

		const { dir } = await apps.projectFolder(ws.id, crm.id);
		await mkdir(path.join(dir, "node_modules"));
		const copy = await apps.duplicateProject(ws.id, crm.id);
		expect(copy).toMatchObject({ name: "Sales CRM copy", type: "app" });
		const copied = (await apps.projectFolder(ws.id, copy.id)).dir;
		expect((await readdir(copied)).sort()).toEqual(["lib", "project.json"]);
		expect(await readFile(path.join(copied, "lib", "data", "deals.json"), "utf8")).toBe("[]");
	});
});
