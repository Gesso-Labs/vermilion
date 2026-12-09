import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { type CallToolResult, ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Bridge, type BridgeOptions, createBridge, unreachableMessage } from "../src/bridge.ts";
import { type DevCommand, devCommand, findBun, type Launch, launchVermilion, type Runtime } from "../src/launch.ts";

const URL_ = new URL("http://localhost:4317/mcp");

/** A stand-in for the Vermilion server: sessions keyed by id, each answering `whoami` with the client it saw. */
function fakeServer({ running = true } = {}) {
	const sessions = new Map<string, WebStandardStreamableHTTPServerTransport>();
	let started = 0;
	let up = running;
	const fetch: FetchLike = async (url, init) => {
		// What fetch does when nothing listens on the port.
		if (!up) throw new TypeError("Unable to connect. Is the computer able to access the url?");
		const req = new Request(String(url), init);
		const id = req.headers.get("mcp-session-id");
		if (id) {
			const transport = sessions.get(id);
			if (!transport)
				return Response.json({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null }, { status: 404 });
			return transport.handleRequest(req);
		}
		const server = new McpServer({ name: "vermilion", version: "0.1.0" }, { instructions: "Open a project first." });
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: () => crypto.randomUUID(),
			onsessioninitialized: (sid) => {
				sessions.set(sid, transport);
				started++;
			},
		});
		server.registerTool("whoami", { inputSchema: z.object({ greeting: z.string() }) }, async ({ greeting }) => ({
			content: [{ type: "text", text: `${greeting}, ${server.server.getClientVersion()?.name ?? "?"}` }],
		}));
		await server.connect(transport);
		return transport.handleRequest(req);
	};
	return {
		fetch,
		sessions,
		started: () => started,
		/** Forgets every session, as a restarted server does. */
		restart: () => sessions.clear(),
		/** Vermilion started or stopped. */
		setRunning: (running: boolean) => {
			up = running;
		},
	};
}

const textOf = (result: unknown) => (result as CallToolResult).content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("\n");

describe("stdio bridge", () => {
	const open: { client: Client; bridge: Bridge }[] = [];

	afterEach(async () => {
		for (const { client, bridge } of open.splice(0)) {
			await client.close().catch(() => {});
			await bridge.close();
		}
	});

	async function connect(fetch: FetchLike, logs: string[] = [], extra: Pick<BridgeOptions, "launch" | "retryMs"> = {}) {
		const [clientSide, bridgeSide] = InMemoryTransport.createLinkedPair();
		const closed = Promise.withResolvers<void>();
		const bridge = createBridge({
			url: URL_,
			local: bridgeSide,
			upstream: (url) => new StreamableHTTPClientTransport(url, { fetch }),
			log: (line) => logs.push(line),
			onClosed: () => closed.resolve(),
			...extra,
		});
		await bridge.start();
		const client = new Client({ name: "codex-mcp-client", version: "1.0.0" });
		open.push({ client, bridge });
		return { client, bridge, clientSide, closed: closed.promise, connected: client.connect(clientSide) };
	}

	test("passes the handshake, tools and calls through unchanged", async () => {
		const server = fakeServer();
		const { client, connected } = await connect(server.fetch);
		await connected;
		expect(client.getInstructions()).toBe("Open a project first.");
		expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["whoami"]);
		// The server sees the real client's name, not the bridge's.
		expect(textOf(await client.callTool({ name: "whoami", arguments: { greeting: "Hi" } }))).toBe("Hi, codex-mcp-client");
	});

	test("starts a new session when the server restarted, without the client noticing", async () => {
		const server = fakeServer();
		const logs: string[] = [];
		const { client, connected } = await connect(server.fetch, logs);
		await connected;
		server.restart();
		expect(textOf(await client.callTool({ name: "whoami", arguments: { greeting: "Again" } }))).toBe("Again, codex-mcp-client");
		expect(server.started()).toBe(2);
		expect(logs).toContain("Vermilion restarted: starting a new session.");
	});

	test("connects when Vermilion isn't running and offers vermilion_setup", async () => {
		const server = fakeServer({ running: false });
		const { client, connected } = await connect(server.fetch);
		await connected;
		expect(client.getServerVersion()?.name).toBe("vermilion");
		expect(client.getInstructions()).toContain("Call vermilion_setup");
		expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["vermilion_setup"]);
		expect((await client.listPrompts()).prompts).toEqual([]);
		const setup = textOf(await client.callTool({ name: "vermilion_setup", arguments: {} }));
		expect(setup).toContain("git clone https://github.com/Gesso-Labs/vermilion && cd vermilion && bun install && bun run dev");
		expect(setup).toContain("VERMILION_DIR");
		const other = await client.callTool({ name: "code_read", arguments: {} });
		expect(other.isError).toBe(true);
		expect(textOf(other)).toContain("code_read isn't available yet");
	});

	test("switches to Vermilion's tools once it answers", async () => {
		const server = fakeServer({ running: false });
		const logs: string[] = [];
		const { client, connected } = await connect(server.fetch, logs, { retryMs: 10 });
		const changed = Promise.withResolvers<void>();
		client.setNotificationHandler(ToolListChangedNotificationSchema, () => changed.resolve());
		await connected;
		expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["vermilion_setup"]);
		server.setRunning(true);
		await changed.promise;
		expect(logs).toContain("Vermilion is running: connected.");
		expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["whoami"]);
		// The replayed handshake is the client's own.
		expect(textOf(await client.callTool({ name: "whoami", arguments: { greeting: "Hi" } }))).toBe("Hi, codex-mcp-client");
		expect(server.started()).toBe(1);
	});

	test("starts Vermilion from VERMILION_DIR and says so", async () => {
		const dir = await mkdtemp(path.join(tmpdir(), "vermilion-checkout-"));
		try {
			await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "design-studio", workspaces: ["apps/*", "packages/*"] }));
			await mkdir(path.join(dir, "apps", "server"), { recursive: true });
			const spawned: DevCommand[] = [];
			const launches: Launch[] = [];
			const launch = () => {
				const result = launchVermilion(dir, (command) => spawned.push(command));
				launches.push(result);
				return result;
			};
			const { client, connected } = await connect(fakeServer({ running: false }).fetch, [], { launch });
			await connected;
			// Under Bun (as here), with its own executable.
			expect(spawned).toEqual([devCommand(dir, process.execPath)]);
			expect(spawned[0]?.args).toEqual(["run", "dev"]);
			expect(spawned[0]?.cwd).toBe(dir);
			expect(client.getInstructions()).toContain(`Vermilion is starting (from ${dir})`);
			expect(textOf(await client.callTool({ name: "vermilion_setup", arguments: {} }))).toContain(`it's starting from ${dir}`);
			// Once per bridge, however many requests come in while it starts.
			await client.listTools();
			expect(launches).toHaveLength(1);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	test("answers requests with how to start Vermilion when it stops after connecting", async () => {
		const server = fakeServer();
		const { client, connected } = await connect(server.fetch);
		await connected;
		server.setRunning(false);
		await expect(client.listTools()).rejects.toThrow("Start Vermilion");
	});

	test("closes when the client goes away", async () => {
		const server = fakeServer();
		const { clientSide, connected, closed } = await connect(server.fetch);
		await connected;
		expect(server.sessions.size).toBe(1);
		await clientSide.close();
		await closed;
	});
});

describe("unreachableMessage", () => {
	test("asks to update a Vermilion that answers without an MCP endpoint, and to start one that doesn't answer", () => {
		expect(unreachableMessage(URL_, new StreamableHTTPError(404, "Not found"))).toContain("older than MCP support");
		const refused = unreachableMessage(URL_, new TypeError("fetch failed"));
		expect(refused).toContain("Start Vermilion");
		expect(refused).not.toContain("older than MCP support");
	});
});

describe("starting Vermilion", () => {
	test("finds Bun's executable under Node: on PATH, inside an npm global install, or in ~/.bun/bin", async () => {
		const root = await mkdtemp(path.join(tmpdir(), "vermilion-find-bun-"));
		try {
			const node = { bun: false, execPath: "node" };
			const npmBin = path.join(root, "npm");
			const home = path.join(root, "home");
			// npm's global bin holds a bun.cmd shim (which can't run detached) and the real exe below it.
			await mkdir(path.join(npmBin, "node_modules", "bun", "bin"), { recursive: true });
			await writeFile(path.join(npmBin, "bun.cmd"), "");
			await writeFile(path.join(npmBin, "node_modules", "bun", "bin", "bun.exe"), "");
			await mkdir(path.join(home, ".bun", "bin"), { recursive: true });
			await writeFile(path.join(home, ".bun", "bin", "bun"), "");
			const windows: Runtime = { ...node, platform: "win32", path: `${path.join(root, "empty")};${npmBin}`, home: root };
			expect(findBun(windows)).toBe(path.join(npmBin, "node_modules", "bun", "bin", "bun.exe"));
			expect(findBun({ ...node, platform: "linux", path: npmBin, home })).toBe(path.join(home, ".bun", "bin", "bun"));
			expect(findBun({ ...node, platform: "linux", path: "", home: root })).toBeNull();
			expect(findBun({ bun: true, execPath: "/opt/bun", platform: "linux", path: "", home: root })).toBe("/opt/bun");

			await writeFile(path.join(root, "package.json"), JSON.stringify({ workspaces: ["apps/*"] }));
			await mkdir(path.join(root, "apps", "server"), { recursive: true });
			const noBun = launchVermilion(root, () => {}, { ...node, platform: "linux", path: "", home: path.join(root, "apps") });
			expect(noBun).toMatchObject({ state: "failed", error: "Bun isn't installed, or isn't on PATH (https://bun.sh)." });
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});

	test("doesn't start anything without a checkout", async () => {
		const spawn = () => {
			throw new Error("should not start");
		};
		expect(launchVermilion(undefined, spawn)).toEqual({ state: "unset" });
		expect(launchVermilion("  ", spawn)).toEqual({ state: "unset" });
		const dir = await mkdtemp(path.join(tmpdir(), "vermilion-not-checkout-"));
		try {
			expect(launchVermilion(dir, spawn)).toMatchObject({ state: "invalid", reason: "it has no package.json" });
			await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
			expect(launchVermilion(dir, spawn)).toMatchObject({ state: "invalid", reason: "its package.json has no workspaces" });
			await writeFile(path.join(dir, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
			expect(launchVermilion(dir, spawn)).toMatchObject({ state: "invalid", reason: "it has no apps/server folder" });
			await mkdir(path.join(dir, "apps", "server"), { recursive: true });
			expect(launchVermilion(dir, spawn)).toMatchObject({ state: "failed", error: "should not start" });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
