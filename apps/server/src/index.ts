/**
 * Vermilion local server.
 *
 * Runs an AI design agent (omp, Claude Agent, … see src/providers.ts) and connects it to the open studio tab over a
 * WebSocket (`/ws`): the agent gets the design_* tools, which execute inside the studio, and the studio gets the agent's
 * transcript. The studio chooses the agent and saves API keys over the same connection; the choice and the keys are
 * kept in ~/.vermilion/agent-server.json (VERMILION_CONFIG overrides the path). The same port serves the `/api` routes
 * for workspaces and projects, which live in ~/Vermilion (VERMILION_HOME overrides it), and `/mcp`, where outside
 * agents (Claude Code, Cursor, Codex, …) use the same tools over MCP (see lib/mcp.ts). The studio UI is apps/web.
 *
 *   bun src/index.ts [--agent omp|claude] [--port 4317] [--model <pattern>] [--thinking <level>] [--no-image-gen]
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { errorText } from "@design-studio/agent-core";
import { createCodeProjects } from "@design-studio/code-projects";
import { CODE_TOOLS, DESIGN_SYSTEM_PROMPT, DESIGN_TOOLS } from "@design-studio/design-tools";
import { createSkillLibrary, createToolExecutor, type OpenProject, type StudioCall, typecheck } from "@design-studio/design-tools/server";
import { ClientMessage, describeIssues, type ServerMessage } from "@design-studio/protocol";
import { createBrowserInstaller, createRenderer } from "@design-studio/renderer";
import { isCodeProjectType, MAX_VIDEO_BYTES } from "@design-studio/workspace";
import { createWorkspaceStore } from "@design-studio/workspace/server";
import { version } from "../package.json";
import { config } from "./config.ts";
import { createApiHandler, statusFromState } from "./lib/api.ts";
import { addClient, broadcast, type Client, callClient, newestClient, removeClient, settleToolCall } from "./lib/bridge.ts";
import { createHub } from "./lib/hub.ts";
import { createMcpEndpoint } from "./lib/mcp.ts";
import { createPublisher } from "./lib/publish.ts";
import { createThumbnailer } from "./lib/thumbnails.ts";
import { createPublishConfigStore, createUserConfigStore, publishConfigPath, userConfigPath } from "./lib/user-config.ts";
import { providers } from "./providers.ts";

const send = (ws: Client, msg: ServerMessage) => ws.send(JSON.stringify(msg));

await mkdir(config.workDir, { recursive: true });
const store = createUserConfigStore(userConfigPath());
const publisher = createPublisher({
	settings: createPublishConfigStore(publishConfigPath()),
	apiUrl: config.vercelApiUrl,
	// The project's own type check before uploading: Vercel's build would stop on the same errors.
	check: async (dir, signal) => {
		// Mid-install the compiler can't find the packages yet; Vercel installs them itself.
		if (codeProjects.dev.status(dir).state === "installing") return null;
		const result = await typecheck(dir, signal);
		if (!/^TypeScript: (\d+|some) error/.test(result)) return null;
		const lines = result.split("\n");
		return `The type check found problems; Vercel's build may stop on them.\n${lines.slice(0, 16).join("\n")}${lines.length > 16 ? "\n…" : ""}`;
	},
	log: (line) => console.log(line),
});
const codeProjects = createCodeProjects();
const workspaces = createWorkspaceStore({ root: config.workspacesRoot, scaffold: codeProjects.scaffold });
const browser = createBrowserInstaller({ log: (line) => console.log(line) });
const renderer = createRenderer({ onMissing: () => browser.markMissing() });
const thumbnails = createThumbnailer({
	dev: codeProjects.dev,
	renderer,
	writeThumbnail: workspaces.writeThumbnail,
	log: (line) => console.log(line),
});

/** Outside agents (MCP) have no runs: their changed code projects get new thumbnails once they pause this long. */
const MCP_THUMBNAIL_PAUSE_MS = 20_000;
let mcpPause: Timer | undefined;

/** The tool executor for an agent working on `openProject`, with design tools running through `callStudioTab`. */
function createExecutor(openProject: () => Promise<OpenProject | null>, callStudioTab: StudioCall, outside: boolean) {
	return createToolExecutor({
		callStudio: callStudioTab,
		openProject,
		code: codeProjects,
		renderer,
		onFilesChanged: (open) => {
			thumbnails.changed(open);
			if (outside) {
				clearTimeout(mcpPause);
				mcpPause = setTimeout(() => thumbnails.runEnded(), MCP_THUMBNAIL_PAUSE_MS);
			}
			workspaces
				.touchProject(open.project.workspaceId, open.project.id)
				.catch((err: unknown) => console.log(`Couldn't mark "${open.project.name}" as edited: ${errorText(err)}`));
		},
	});
}
/** Design tools of a project's conversation run in a tab that has that project open (null: a tab without a project). */
function callProjectTab(project: OpenProject | null): StudioCall {
	return (name, args, signal) => {
		const tab = hub.tabFor(project && { workspaceId: project.project.workspaceId, projectId: project.project.id });
		if (!tab) throw new Error("The Design Studio isn't open. Ask the user to open the studio in the browser and keep that tab open.");
		return callClient(tab, name, args, signal);
	};
}

const hub = createHub<Client>({
	providers,
	store,
	preferredAgent: config.agent,
	sessionOptions: (provider, project) => {
		const flags = provider.id === config.flagsAgent;
		const ref = project && { workspaceId: project.project.workspaceId, projectId: project.project.id };
		return {
			tools: [...DESIGN_TOOLS, ...CODE_TOOLS],
			// The tools work on this conversation's project, looked up again on each call (it may have been renamed).
			execute: createExecutor(
				async () => (ref ? workspaces.projectFolder(ref.workspaceId, ref.projectId) : null),
				callProjectTab(project),
				false,
			),
			systemPrompt: DESIGN_SYSTEM_PROMPT,
			workDir: config.workDir,
			// The project's conversation with this agent, kept in the project so it survives restarts.
			...(project ? { chatDir: path.join(project.dir, ".vermilion", "chat", provider.id) } : {}),
			...(flags && config.modelPattern ? { model: config.modelPattern } : {}),
			...(flags && config.thinking ? { thinking: config.thinking } : {}),
			imageGen: config.imageGen,
		};
	},
	broadcast,
	send,
	settleToolCall,
	resolveProject: (ref) => workspaces.projectFolder(ref.workspaceId, ref.projectId),
	projectOpened: (open) => {
		if (isCodeProjectType(open.project.type)) thumbnails.watch(open);
	},
	tabOpenedProject: (client, ref) => mcp.tabOpenedProject(client, ref),
	watchProject: (open, emit) =>
		codeProjects.watch(open.dir, emit, (err) => console.log(`Stopped watching "${open.project.name}" for changes: ${errorText(err)}`)),
	saveAttachments: (open, images) =>
		codeProjects.saveAttachments(
			open.dir,
			images.map((image) => Buffer.from(image.data, "base64")),
		),
	runEnded: () => thumbnails.runEnded(),
	log: (line) => console.log(line),
});

console.log(`Settings: ${store.file}`);
try {
	await hub.start();
} catch (err) {
	console.error(errorText(err));
	process.exit(1);
}

const api = createApiHandler({
	store: workspaces,
	code: codeProjects,
	status: () => statusFromState(hub.state(), workspaces.root, { busyProjects: hub.busyProjects(), renderer: browser.status() }),
	installRenderer: () => browser.install(),
	publish: publisher,
	skills: createSkillLibrary(),
	isAllowedOrigin: config.isAllowedOrigin,
});

const mcp = createMcpEndpoint<Client>({
	studio: {
		tabsWith: (project) => hub.tabsWith(project),
		agentBusyOn: (project) => hub.agentBusyOn(project),
		send,
		callTab: callClient,
	},
	workspaces,
	createExecutor: (openProject, callStudioTab) => createExecutor(openProject, callStudioTab, true),
	studioUrl: () => config.studioUrl ?? newestClient()?.data.origin ?? "http://localhost:3001",
	isAllowedOrigin: config.isAllowedOrigin,
	version,
	useLibrary: () => hub.useLibrary(),

	log: (line) => console.log(line),
});

let seq = 0;

Bun.serve<{ id: number; origin: string }>({
	port: config.port,
	hostname: "127.0.0.1",
	// Video uploads (POST …/media) are the largest bodies; every route caps its own body (see lib/api.ts).
	maxRequestBodySize: MAX_VIDEO_BYTES + 1024 * 1024,
	fetch(req, server) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return Response.json({ ok: true });
		if (url.pathname === "/mcp") {
			// Tool calls (site_screenshot starting a dev server, design renders) and the server-to-client stream outlast the idle limit.
			server.timeout(req, 0);
			return mcp.handle(req);
		}
		if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
			// Starting a dev server waits for `bun install` and the first compile: minutes, not the default 10 s idle limit.
			if (req.method === "POST" && url.pathname.endsWith("/dev/start")) server.timeout(req, 0);
			return api(req);
		}
		if (url.pathname !== "/ws") return new Response("Not found", { status: 404 });
		// Only the studio may drive the agent; this blocks other websites open in the same browser.
		const origin = req.headers.get("origin");
		if (!origin || !config.isAllowedOrigin(origin)) return new Response("Forbidden origin", { status: 403 });
		if (server.upgrade(req, { data: { id: ++seq, origin } })) return undefined;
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
			hub.clientClosed(ws);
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
console.log(
	`\nVermilion server ready → http://localhost:${config.port} (agent: ws://localhost:${config.port}/ws, MCP: http://localhost:${config.port}/mcp)\n`,
);

const shutdown = async () => {
	thumbnails.dispose();
	publisher.dispose();
	clearTimeout(mcpPause);
	await mcp.close();
	await Promise.all([hub.dispose().catch(() => {}), codeProjects.dev.stopAll().catch(() => {}), renderer.close()]);
	process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
