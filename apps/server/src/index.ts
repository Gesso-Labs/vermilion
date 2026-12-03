/**
 * Vermilion local server.
 *
 * Runs an AI design agent (omp, Claude Agent, … see src/providers.ts) and connects it to the open studio tab over a
 * WebSocket (`/ws`): the agent gets the design_* tools, which execute inside the studio, and the studio gets the agent's
 * transcript. The studio chooses the agent and saves API keys over the same connection; the choice and the keys are
 * kept in ~/.vermilion/agent-server.json (VERMILION_CONFIG overrides the path). The same port serves the `/api` routes
 * for workspaces and projects, which live in ~/Vermilion (VERMILION_HOME overrides it). The studio UI is apps/web.
 *
 *   bun src/index.ts [--agent omp|claude] [--port 4317] [--model <pattern>] [--thinking <level>] [--no-image-gen]
 */
import { mkdir } from "node:fs/promises";
import { errorText } from "@design-studio/agent-core";
import { DESIGN_SYSTEM_PROMPT, DESIGN_TOOLS } from "@design-studio/design-tools";
import { createToolExecutor } from "@design-studio/design-tools/server";
import { ClientMessage, describeIssues, type ServerMessage } from "@design-studio/protocol";
import { createWorkspaceStore } from "@design-studio/workspace/server";
import { config } from "./config.ts";
import { createApiHandler, statusFromState } from "./lib/api.ts";
import { addClient, broadcast, type Client, callStudio, removeClient, setActiveClient, settleToolCall } from "./lib/bridge.ts";
import { createHub } from "./lib/hub.ts";
import { createUserConfigStore, userConfigPath } from "./lib/user-config.ts";
import { providers } from "./providers.ts";

const send = (ws: Client, msg: ServerMessage) => ws.send(JSON.stringify(msg));

await mkdir(config.workDir, { recursive: true });
const execute = createToolExecutor(callStudio);
const store = createUserConfigStore(userConfigPath());

const hub = createHub<Client>({
	providers,
	store,
	preferredAgent: config.agent,
	sessionOptions: (provider) => {
		const flags = provider.id === config.flagsAgent;
		return {
			tools: DESIGN_TOOLS,
			execute,
			systemPrompt: DESIGN_SYSTEM_PROMPT,
			workDir: config.workDir,
			...(flags && config.modelPattern ? { model: config.modelPattern } : {}),
			...(flags && config.thinking ? { thinking: config.thinking } : {}),
			imageGen: config.imageGen,
		};
	},
	broadcast,
	setActiveClient,
	settleToolCall,
	log: (line) => console.log(line),
});

console.log(`Settings: ${store.file}`);
try {
	await hub.start();
} catch (err) {
	console.error(errorText(err));
	process.exit(1);
}

const workspaces = createWorkspaceStore({ root: config.workspacesRoot });
const api = createApiHandler({
	store: workspaces,
	status: () => statusFromState(hub.state(false), workspaces.root),
	isAllowedOrigin: config.isAllowedOrigin,
});

let seq = 0;

Bun.serve<{ id: number }>({
	port: config.port,
	hostname: "127.0.0.1",
	fetch(req, server) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return Response.json({ ok: true });
		if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return api(req);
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
			send(ws, hub.state());
		},
		async message(ws: Client, raw) {
			try {
				const parsed = ClientMessage.safeParse(JSON.parse(String(raw)));
				if (!parsed.success) throw new Error(`Invalid message from the studio: ${describeIssues(parsed.error)}`);
				await hub.handleMessage(parsed.data, ws);
			} catch (err) {
				send(ws, { type: "error", message: errorText(err) });
			}
		},
		close(ws: Client) {
			removeClient(ws);
		},
	},
});

const running = hub.running();
if (running) {
	const current = running.session.state();
	console.log(`Agent:   ${running.provider.name} (${current.harness}; ${running.detail})`);
	console.log(`Model:   ${current.model ? `${current.model.provider}/${current.model.id}` : "none"}`);
	console.log(`Tools:   ${current.tools.join(", ")}`);
} else console.log("Agent:   none yet");
console.log(`Origins: ${process.env.STUDIO_ORIGINS || "any http://localhost or 127.0.0.1 port"}`);
console.log(`Workspaces: ${workspaces.root}`);
console.log(`\nVermilion server ready → http://localhost:${config.port} (agent: ws://localhost:${config.port}/ws)\n`);

const shutdown = async () => {
	await hub.dispose().catch(() => {});
	process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
