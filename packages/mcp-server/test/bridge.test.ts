import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { type Bridge, createBridge } from "../src/bridge.ts";

const URL_ = new URL("http://localhost:4317/mcp");

/** A stand-in for the Vermilion server: sessions keyed by id, each answering `whoami` with the client it saw. */
function fakeServer() {
	const sessions = new Map<string, WebStandardStreamableHTTPServerTransport>();
	let started = 0;
	const fetch: FetchLike = async (url, init) => {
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

	async function connect(fetch: FetchLike, logs: string[] = []) {
		const [clientSide, bridgeSide] = InMemoryTransport.createLinkedPair();
		const closed = Promise.withResolvers<void>();
		const bridge = createBridge({
			url: URL_,
			local: bridgeSide,
			upstream: (url) => new StreamableHTTPClientTransport(url, { fetch }),
			log: (line) => logs.push(line),
			onClosed: () => closed.resolve(),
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

	test("answers requests with how to start Vermilion when it isn't running", async () => {
		const down: FetchLike = async () => {
			throw new TypeError("Unable to connect");
		};
		const { connected } = await connect(down);
		await expect(connected).rejects.toThrow("Start Vermilion");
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
