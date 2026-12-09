import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "@design-studio/code-projects";
import { CODE_TOOLS, DESIGN_TOOLS } from "@design-studio/design-tools";
import { createToolExecutor } from "@design-studio/design-tools/server";
import { EXTERNAL_TEXT_LIMIT, ServerMessage, type ToolOutput } from "@design-studio/protocol";
import { createRenderer } from "@design-studio/renderer";
import { createWorkspaceStore, type WorkspaceStore } from "@design-studio/workspace/server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ProjectId } from "../src/lib/hub.ts";
import { AGENT_BUSY, clip, createMcpEndpoint, friendlyClientName, type McpEndpoint, NO_PROJECT } from "../src/lib/mcp.ts";

const STUDIO = "http://localhost:3001";
const MCP_URL = new URL("http://localhost:4317/mcp");
const RENDER: ToolOutput = { text: "Rendered 1080×1080", images: [{ data: "iVBORw0KGgo=", mimeType: "image/png" }] };

/** The studio side: tabs with the project each has open, and what was sent to them. */
interface FakeStudio {
	tabs: Map<string, ProjectId>;
	/** Most recently active first, as the hub orders them. */
	order: string[];
	busy: boolean;
	sent: { tab: string; msg: ServerMessage }[];
	calls: { tab: string; name: string; args: unknown }[];
}

const same = (a: ProjectId, b: ProjectId) => a.workspaceId === b.workspaceId && a.projectId === b.projectId;

describe("MCP endpoint", () => {
	let root: string;
	let store: WorkspaceStore;
	let studio: FakeStudio;
	let endpoint: McpEndpoint<string>;
	let clock: number;
	const clients: Client[] = [];
	const code = createCodeProjects({ portRange: [4680, 4689] });
	const renderer = createRenderer();

	beforeEach(async () => {
		root = await mkdtemp(path.join(tmpdir(), "vermilion-mcp-"));
		store = createWorkspaceStore({ root, warn: () => {}, scaffold: code.scaffold });
		studio = { tabs: new Map(), order: [], busy: false, sent: [], calls: [] };
		clock = 1_000_000;
		endpoint = createMcpEndpoint<string>({
			studio: {
				tabsWith: (project) =>
					studio.order.filter((tab) => {
						const open = studio.tabs.get(tab);
						return !!open && same(open, project);
					}),
				agentBusyOn: () => studio.busy,
				send: (tab, msg) => studio.sent.push({ tab, msg: ServerMessage.parse(msg) }),
				callTab: async (tab, name, args) => {
					studio.calls.push({ tab, name, args });
					return RENDER;
				},
			},
			workspaces: store,
			createExecutor: (openProject, callStudio) => createToolExecutor({ callStudio, openProject, code, renderer }),
			studioUrl: () => STUDIO,
			isAllowedOrigin: (origin) => origin === STUDIO,
			version: "0.1.0",
			log: () => {},
			idleMs: 60_000,
			now: () => clock,
		});
	});

	afterEach(async () => {
		await Promise.all(clients.splice(0).map((c) => c.close().catch(() => {})));
		await endpoint.close();
		await rm(root, { recursive: true, force: true });
	});

	/** Requests go straight to the endpoint, as Bun.serve would hand them over. */
	const fetchVia =
		(origin?: string): FetchLike =>
		(url, init) => {
			const headers = new Headers(init?.headers);
			headers.set("host", "localhost:4317");
			if (origin) headers.set("origin", origin);
			return endpoint.handle(new Request(String(url), { ...init, headers }));
		};

	async function connect(name = "claude-code", origin?: string): Promise<Client> {
		const client = new Client({ name, version: "1.0.0" });
		await client.connect(new StreamableHTTPClientTransport(MCP_URL, { fetch: fetchVia(origin) }));
		clients.push(client);
		return client;
	}

	async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ text: string; result: CallToolResult }> {
		const result = (await client.callTool({ name, arguments: args })) as CallToolResult;
		const text = result.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("\n");
		return { text, result };
	}

	const sentTo = (tab: string, type: ServerMessage["type"]) =>
		studio.sent.filter((s) => s.tab === tab && s.msg.type === type).map((s) => s.msg);

	async function createSite(client: Client, name = "Launch site"): Promise<ProjectId> {
		const { text } = await call(client, "vermilion_create_project", { name, type: "website", template: "blank" });
		const url = /Studio URL: (\S+)/.exec(text)?.[1] ?? "";
		const [workspaceId = "", projectId = ""] = url.replace(`${STUDIO}/p/`, "").split("/");
		return { workspaceId, projectId };
	}

	test("lists the Vermilion tools and every design and code tool, with instructions and the guide prompt", async () => {
		const client = await connect();
		const { tools } = await client.listTools();
		const names = tools.map((t) => t.name);
		for (const name of ["vermilion_list_projects", "vermilion_create_project", "vermilion_open_project", "vermilion_guide"]) {
			expect(names).toContain(name);
		}
		for (const tool of [...DESIGN_TOOLS, ...CODE_TOOLS]) expect(names).toContain(tool.name);
		const write = tools.find((t) => t.name === "code_write_file");
		expect(write?.inputSchema.required).toEqual(["path", "content"]);
		expect(client.getInstructions()).toContain("vermilion_open_project");
		const { prompts } = await client.listPrompts();
		expect(prompts.map((p) => p.name)).toEqual(["vermilion_guide"]);
	});

	test("creates and opens projects; the guide follows the open project's type", async () => {
		const client = await connect();
		const site = await createSite(client);
		expect(site.projectId).toBe("launch-site");

		const { text: listed } = await call(client, "vermilion_list_projects");
		expect(listed).toContain(`- launch-site: "Launch site", website`);

		const { text: guide } = await call(client, "vermilion_guide");
		expect(guide).toContain("# Websites and web apps");
		expect(guide).not.toContain("# The document model");

		const { text: created } = await call(client, "vermilion_create_project", {
			name: "Poster",
			type: "canvas",
			size: { width: 1080, height: 1350 },
		});
		expect(created).toContain(`Studio URL: ${STUDIO}/p/${site.workspaceId}/poster`);
		expect(created).toContain("Studio tab open: no");
		expect((await store.getProject(site.workspaceId, "poster")).size).toEqual({ width: 1080, height: 1350 });

		studio.tabs.set("tab-1", site);
		studio.order = ["tab-1"];
		const { text: opened } = await call(client, "vermilion_open_project", { workspace: site.workspaceId, project: site.projectId });
		expect(opened).toContain(`Studio URL: ${STUDIO}/p/${site.workspaceId}/launch-site`);
		expect(opened).toContain("Studio tab open: yes");
		// The tab that has the project open learns that Claude Code is on it.
		expect(sentTo("tab-1", "external_session")).toEqual([
			{ type: "external_session", project: site, session: expect.any(String), client: "Claude Code", state: "connected" },
		]);

		const prompt = await client.getPrompt({ name: "vermilion_guide" });
		expect(JSON.stringify(prompt.messages)).toContain("launch-site");
	});

	test("a code tool writes the file and mirrors its start and end to the tabs that have the project open", async () => {
		const client = await connect();
		const site = await createSite(client);
		studio.tabs.set("tab-1", site);
		studio.tabs.set("tab-2", { workspaceId: site.workspaceId, projectId: "other" });
		studio.order = ["tab-2", "tab-1"];

		const { text, result } = await call(client, "code_write_file", { path: "app/hello.txt", content: "Hi from Claude Code" });
		expect(result.isError).toBeFalsy();
		expect(text).toContain("app/hello.txt");
		const { dir } = await store.projectFolder(site.workspaceId, site.projectId);
		expect(await readFile(path.join(dir, "app", "hello.txt"), "utf8")).toBe("Hi from Claude Code");

		const activity = sentTo("tab-1", "external_activity");
		expect(activity).toHaveLength(2);
		const [start, end] = activity;
		expect(start).toMatchObject({
			phase: "start",
			name: "code_write_file",
			client: "Claude Code",
			project: site,
			args: { path: "app/hello.txt" },
		});
		expect(end).toMatchObject({ phase: "end", name: "code_write_file", isError: false });
		if (start?.type !== "external_activity" || end?.type !== "external_activity") throw new Error("expected activity");
		expect(end.id).toBe(start.id);
		expect(end.text).toContain("app/hello.txt");
		expect(sentTo("tab-2", "external_activity")).toEqual([]);

		// A failing call ends with the error.
		const failed = await call(client, "code_read_file", { path: "missing.ts" });
		expect(failed.result.isError).toBe(true);
		expect(sentTo("tab-1", "external_activity").at(-1)).toMatchObject({ phase: "end", name: "code_read_file", isError: true });
	});

	test("design tools need a studio tab with the project open and an idle built-in agent", async () => {
		const client = await connect("cursor-vscode");
		expect((await call(client, "design_render")).text).toBe(NO_PROJECT);

		await call(client, "vermilion_create_project", { name: "Poster", type: "canvas" });
		const workspaceId = (await store.listWorkspaces())[0]?.id ?? "";
		const poster = { workspaceId, projectId: "poster" };
		const missing = await call(client, "design_render");
		expect(missing.result.isError).toBe(true);
		expect(missing.text).toContain(`open ${STUDIO}/p/${workspaceId}/poster in the browser`);
		expect(studio.calls).toEqual([]);

		// Runs in the most recently active tab that has the project open; images come back as image content.
		studio.tabs.set("tab-old", poster);
		studio.tabs.set("tab-new", poster);
		studio.order = ["tab-new", "tab-old"];
		const rendered = await call(client, "design_render", { annotate: true });
		expect(rendered.text).toBe(RENDER.text);
		expect(rendered.result.content).toContainEqual({ type: "image", data: "iVBORw0KGgo=", mimeType: "image/png" });
		expect(studio.calls).toEqual([{ tab: "tab-new", name: "design_render", args: { annotate: true } }]);
		expect(sentTo("tab-old", "external_activity").at(-1)).toMatchObject({ phase: "end", client: "Cursor", images: RENDER.images });

		studio.busy = true;
		const busy = await call(client, "design_render");
		expect(busy.result.isError).toBe(true);
		expect(busy.text).toBe(AGENT_BUSY);
		expect(studio.calls).toHaveLength(1);
	});

	test("each session has its own project", async () => {
		const a = await connect("claude-code");
		const b = await connect("codex-mcp-client");
		const site = await createSite(a, "Site A");
		const other = await createSite(b, "Site B");
		studio.tabs.set("tab-a", site);
		studio.tabs.set("tab-b", other);
		studio.order = ["tab-a", "tab-b"];
		await call(a, "code_write_file", { path: "a.txt", content: "a" });
		await call(b, "code_write_file", { path: "b.txt", content: "b" });
		expect(sentTo("tab-a", "external_activity").map((m) => m.type === "external_activity" && m.client)).toEqual([
			"Claude Code",
			"Claude Code",
		]);
		expect(sentTo("tab-b", "external_activity").map((m) => m.type === "external_activity" && m.client)).toEqual(["Codex", "Codex"]);
		expect(endpoint.sessionCount()).toBe(2);
	});

	test("rejects requests from other browser origins and non-loopback hosts", async () => {
		await expect(connect("claude-code", "http://evil.example")).rejects.toThrow();
		await expect(connect("claude-code", STUDIO)).resolves.toBeDefined();
		const init = JSON.stringify({
			jsonrpc: "2.0",
			id: 0,
			method: "initialize",
			params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } },
		});
		const res = await endpoint.handle(
			new Request(MCP_URL.href, {
				method: "POST",
				headers: { host: "attacker.example:4317", "content-type": "application/json", accept: "application/json, text/event-stream" },
				body: init,
			}),
		);
		expect(res.status).toBe(403);
		const evil = await endpoint.handle(
			new Request(MCP_URL.href, {
				method: "POST",
				headers: {
					host: "localhost:4317",
					origin: "http://evil.example",
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
				},
				body: init,
			}),
		);
		expect(evil.status).toBe(403);
		expect(endpoint.sessionCount()).toBe(1);
		expect(
			(await endpoint.handle(new Request(MCP_URL.href, { headers: { host: "localhost:4317", "mcp-session-id": "nope" } }))).status,
		).toBe(404);
	});

	test("a tab that opens the project later hears who is on it; a client that left shows as gone once idle", async () => {
		const client = await connect();
		const site = await createSite(client);
		endpoint.tabOpenedProject("tab-late", site);
		expect(sentTo("tab-late", "external_session")).toMatchObject([{ client: "Claude Code", state: "connected" }]);
		studio.tabs.set("tab-late", site);
		studio.order = ["tab-late"];

		// The open server-to-client stream keeps it present however long it is quiet.
		clock += 120_000;
		endpoint.sweep();
		expect(sentTo("tab-late", "external_session")).toHaveLength(1);

		// A client that leaves without ending its session: gone once idle.
		await client.transport?.close();
		clock += 120_000;
		endpoint.sweep();
		expect(sentTo("tab-late", "external_session").at(-1)).toMatchObject({ state: "disconnected" });
	});

	test("ending a session tells the tabs at once", async () => {
		const client = await connect();
		const site = await createSite(client);
		studio.tabs.set("tab", site);
		studio.order = ["tab"];
		const transport = client.transport;
		if (!(transport instanceof StreamableHTTPClientTransport)) throw new Error("expected the HTTP transport");
		await transport.terminateSession();
		expect(sentTo("tab", "external_session").at(-1)).toMatchObject({ state: "disconnected" });
		expect(endpoint.sessionCount()).toBe(0);
	});
});

describe("MCP helpers", () => {
	test("names known clients and falls back for unknown ones", () => {
		expect(friendlyClientName("claude-code")).toBe("Claude Code");
		expect(friendlyClientName("cursor-vscode")).toBe("Cursor");
		expect(friendlyClientName("codex-mcp-client")).toBe("Codex");
		expect(friendlyClientName("my-script")).toBe("An outside agent");
		expect(friendlyClientName(undefined)).toBe("An outside agent");
	});

	test("cuts activity text to the protocol's limit", () => {
		expect(clip("short")).toBe("short");
		const long = clip("x".repeat(EXTERNAL_TEXT_LIMIT + 50));
		expect(long).toHaveLength(EXTERNAL_TEXT_LIMIT);
		expect(long.endsWith("…")).toBe(true);
	});
});
