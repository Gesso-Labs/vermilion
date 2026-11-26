/**
 * Design Studio agent server.
 *
 * Runs an omp (oh-my-pi) agent session through the omp SDK: your installed models, credentials, retries,
 * compaction, todo planning, web search and image generation, plus design_* tools that execute inside the
 * open studio tab over a WebSocket. The studio UI is apps/web.
 *
 *   bun src/index.ts [--port 4317] [--model <pattern>] [--thinking <level>] [--no-image-gen]
 */
import { ClientMessage, describeIssues, type ServerMessage } from "@design-studio/protocol";
import { config } from "./config.ts";
import { addClient, type Client, removeClient } from "./lib/bridge.ts";
import { loadOmp } from "./lib/omp.ts";
import { createDesignSession, errorText } from "./lib/session.ts";

const send = (ws: Client, msg: ServerMessage) => ws.send(JSON.stringify(msg));

console.log("Loading the omp harness…");
const { sdk, z, source } = await loadOmp();
const { session, state, handleMessage, toolNames, modelFallbackMessage } = await createDesignSession(sdk, z);

let seq = 0;

Bun.serve<{ id: number }>({
	port: config.port,
	hostname: "127.0.0.1",
	fetch(req, server) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return Response.json({ ok: true });
		if (url.pathname !== "/ws") return new Response("Not found", { status: 404 });
		// Only the studio may drive the agent; this blocks other websites open in the same browser.
		if (!config.isAllowedOrigin(req.headers.get("origin"))) return new Response("Forbidden origin", { status: 403 });
		if (server.upgrade(req, { data: { id: ++seq } })) return undefined;
		return new Response("WebSocket upgrade failed", { status: 400 });
	},
	websocket: {
		maxPayloadLength: 64 * 1024 * 1024,
		open(ws: Client) {
			addClient(ws);
			send(ws, state());
		},
		async message(ws: Client, raw) {
			try {
				const parsed = ClientMessage.safeParse(JSON.parse(String(raw)));
				if (!parsed.success) throw new Error(`Invalid message from the studio: ${describeIssues(parsed.error)}`);
				await handleMessage(parsed.data, ws);
			} catch (err) {
				send(ws, { type: "error", message: errorText(err) });
			}
		},
		close(ws: Client) {
			removeClient(ws);
		},
	},
});

const model = session.model;
console.log(`Harness: omp SDK from ${source}`);
console.log(`Model:   ${model ? `${model.provider}/${model.id}` : "none"}${modelFallbackMessage ? ` (${modelFallbackMessage})` : ""}`);
console.log(`Tools:   ${toolNames.join(", ")}`);
console.log(`Origins: ${process.env.STUDIO_ORIGINS || "any http://localhost or 127.0.0.1 port"}`);
console.log(`\nAgent server ready → ws://localhost:${config.port}/ws\n`);

const shutdown = async () => {
	await session.dispose().catch(() => {});
	process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
