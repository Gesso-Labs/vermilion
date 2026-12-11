/**
 * Vermilion as an MCP server (Streamable HTTP on `/mcp`), so outside agents (Claude Code, Cursor, Codex, any MCP
 * client) design and build with the same tools the built-in agents use, while the user watches in the studio.
 *
 * Each MCP session has its own current project (vermilion_open_project / vermilion_create_project). Code tools
 * (code_*, site_*) run on the server through the same executor as the built-in agents, so the live project events
 * (files written by the agent, compile state) reach the studio unchanged. Design tools run in a studio tab that has the
 * session's canvas project open: the most recently active one, and never while the built-in agent works on that
 * project. Every tool call is mirrored to the tabs that have the project open (`external_activity`), and so is the
 * session's presence on the project (`external_session`).
 *
 * Only loopback clients reach the server (it listens on 127.0.0.1); requests that carry an Origin header (browsers)
 * must come from an allowed studio origin, and the Host header must name the loopback, against DNS rebinding.
 */
import { errorText, type ToolExecutor } from "@design-studio/agent-core";
import { CODE_TOOLS, DESIGN_SYSTEM_PROMPT, DESIGN_TOOLS, libraryContext, systemPromptFor } from "@design-studio/design-tools";
import type { OpenProject, StudioCall } from "@design-studio/design-tools/server";
import { EXTERNAL_TEXT_LIMIT, type ServerMessage, type ToolOutput } from "@design-studio/protocol";
import { AppTemplate, CreateProject, isCodeProjectType, type Project, WebsiteTemplate } from "@design-studio/workspace";
import type { WorkspaceStore } from "@design-studio/workspace/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ProjectId } from "./hub.ts";

/** What the endpoint needs from the studio side of the server (the hub and the WebSocket bridge). */
export interface McpStudio<Client> {
	/** The tabs that have the project open, the most recently active first. */
	tabsWith(project: ProjectId): Client[];
	/** The built-in agent is in a run on this project. */
	agentBusyOn(project: ProjectId): boolean;
	send(client: Client, msg: ServerMessage): void;
	/** Runs a design tool in this tab. */
	callTab(client: Client, name: string, args: unknown, signal: AbortSignal | undefined): Promise<ToolOutput>;
}

export interface McpEndpointOptions<Client> {
	studio: McpStudio<Client>;
	workspaces: Pick<WorkspaceStore, "listWorkspaces" | "listProjects" | "createProject" | "projectFolder" | "touchProject">;
	/** The tool executor of one session: its project, and its way into the studio for design tools. */
	createExecutor(openProject: () => Promise<OpenProject | null>, callStudio: StudioCall): ToolExecutor;
	/** The studio's origin, e.g. http://localhost:3001 (project URLs are `<origin>/p/<workspace>/<project>`). */
	studioUrl(): string;
	isAllowedOrigin(origin: string): boolean;
	version: string;
	/** Whether the agent uses the skill library on its own (the studio's setting; default true). */
	useLibrary?(): boolean;
	log(line: string): void;
	/** A session without requests or an open stream for this long counts as gone (`external_session` disconnected). */
	idleMs?: number;
	/** Sessions that stay idle this long are dropped (their client must start a new one). */
	expireMs?: number;
	now?: () => number;
}

export interface McpEndpoint<Client> {
	/** Handles one HTTP request to `/mcp`. */
	handle(req: Request): Promise<Response>;
	/** A tab opened a project: tells it which outside agents are on it. */
	tabOpenedProject(client: Client, project: ProjectId): void;
	/** Marks idle sessions as gone and drops expired ones (also runs on a timer). */
	sweep(): void;
	/** Open sessions (for logs and tests). */
	sessionCount(): number;
	close(): Promise<void>;
}

export const MCP_INSTRUCTIONS = `Vermilion is the open-source studio the user designs and builds in: canvas projects (posters, social posts, mockups: HTML layers on an artboard) and website or web app projects (real Next.js code with a live preview). The user watches your work live in the studio.
1. Call vermilion_list_projects, then vermilion_open_project (or vermilion_create_project): every other tool works on this session's open project.
2. Call vermilion_guide and follow it: the workflow, design principles and code conventions for that project type.
3. Canvas projects: design_* tools (the project must be open in a studio tab). Websites and web apps: code_* and site_* tools; edit the project only through them so the studio shows your changes live. Look at your work (design_render, site_screenshot) after every significant change.`;

export const NO_PROJECT = "No project is open in this session. Call vermilion_open_project (or vermilion_create_project) first.";
export const AGENT_BUSY =
	"Vermilion's built-in agent is working on this project in the studio right now. Wait until its run has finished, then try again.";
const UNKNOWN_CLIENT = "An outside agent";
const IDLE_MS = 5 * 60_000;
const EXPIRE_MS = 12 * 60 * 60_000;
const SWEEP_MS = 30_000;
/** design_write and design_add_image (data URLs) can carry large bodies. */
const MAX_BODY_BYTES = 32 * 1024 * 1024;
const PROJECTS_LISTED = 50;

/** Known MCP clients (`clientInfo.name`, lowercased) and how the studio names them. */
const CLIENT_NAMES: [RegExp, string][] = [
	[/claude-code|claude code/, "Claude Code"],
	[/^claude/, "Claude"],
	[/cursor/, "Cursor"],
	[/codex/, "Codex"],
	[/windsurf|codeium/, "Windsurf"],
	[/gemini/, "Gemini CLI"],
	[/copilot|visual studio code|vscode/, "VS Code"],
	[/opencode/, "opencode"],
	[/\bzed\b/, "Zed"],
	[/cline/, "Cline"],
	[/goose/, "Goose"],
	[/continue/, "Continue"],
	[/inspector/, "MCP Inspector"],
];

/** The studio's name for an MCP client, from its `clientInfo.name`. */
export function friendlyClientName(name: string | undefined): string {
	const key = name?.trim().toLowerCase();
	if (!key) return UNKNOWN_CLIENT;
	return CLIENT_NAMES.find(([pattern]) => pattern.test(key))?.[1] ?? UNKNOWN_CLIENT;
}

/** At most EXTERNAL_TEXT_LIMIT characters. */
export function clip(text: string): string {
	return text.length <= EXTERNAL_TEXT_LIMIT ? text : `${text.slice(0, EXTERNAL_TEXT_LIMIT - 1)}…`;
}

const LOOPBACK_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

function jsonRpcError(status: number, message: string): Response {
	return Response.json({ jsonrpc: "2.0", error: { code: status === 404 ? -32001 : -32000, message }, id: null }, { status });
}

function toMcpResult(output: ToolOutput): CallToolResult {
	return {
		content: [
			{ type: "text", text: output.text },
			...(output.images ?? []).map((i) => ({ type: "image" as const, data: i.data, mimeType: i.mimeType })),
		],
	};
}

const text = (value: string): CallToolResult => ({ content: [{ type: "text", text: value }] });

interface Session {
	/** Opaque id the studio sees (not the MCP session id, which authenticates requests). */
	publicId: string;
	server: McpServer;
	transport: WebStandardStreamableHTTPServerTransport;
	project: Project | null;
	lastRequest: number;
	/** Open GET (server-to-client) streams. */
	streams: number;
	/** Shown as connected in the studio. */
	present: boolean;
}

const sameProject = (a: ProjectId, b: ProjectId) => a.workspaceId === b.workspaceId && a.projectId === b.projectId;
const refOf = (project: Project): ProjectId => ({ workspaceId: project.workspaceId, projectId: project.id });

const ListInput = z.object({
	workspace: z.string().optional().describe("A workspace id: list only its projects. Default: every workspace."),
});
const CreateInput = z.object({
	name: z.string().describe("The project's name, e.g. 'Spring launch poster'."),
	type: z
		.enum(["canvas", "website", "app"])
		.describe("canvas: a design on an artboard (posters, posts, mockups); website: a Next.js site; app: a Next.js web app."),
	template: z
		.enum([...WebsiteTemplate.options, ...AppTemplate.options])
		.optional()
		.describe("Website: landing (default) or blank. Web app: dashboard (default) or crm."),
	size: z
		.object({ width: z.number().int(), height: z.number().int() })
		.optional()
		.describe("Canvas only: the artboard size in px (default 1080×1080)."),
	workspace: z.string().optional().describe("A workspace id. Default: the current workspace."),
});
const OpenInput = z.object({
	workspace: z.string().describe("Workspace id (from vermilion_list_projects)."),
	project: z.string().describe("Project id (from vermilion_list_projects)."),
});

export function createMcpEndpoint<Client>(options: McpEndpointOptions<Client>): McpEndpoint<Client> {
	const { studio, workspaces, log } = options;
	const now = options.now ?? Date.now;
	const idleMs = options.idleMs ?? IDLE_MS;
	const expireMs = options.expireMs ?? EXPIRE_MS;
	const sessions = new Map<string, Session>();
	const timer = setInterval(sweep, SWEEP_MS);
	timer.unref();

	const projectUrl = (ref: ProjectId) =>
		`${options.studioUrl().replace(/\/+$/, "")}/p/${encodeURIComponent(ref.workspaceId)}/${encodeURIComponent(ref.projectId)}`;

	const clientName = (s: Session) => friendlyClientName(s.server.server.getClientVersion()?.name);

	function announce(s: Session, project: Project | null, state: "connected" | "disconnected", to?: Client[]): void {
		if (!project) return;
		const ref = refOf(project);
		const msg: ServerMessage = { type: "external_session", project: ref, session: s.publicId, client: clientName(s), state };
		for (const tab of to ?? studio.tabsWith(ref)) studio.send(tab, msg);
	}

	function touch(s: Session): void {
		s.lastRequest = now();
		if (s.present) return;
		s.present = true;
		announce(s, s.project, "connected");
	}

	function drop(id: string): void {
		const s = sessions.get(id);
		if (!s) return;
		sessions.delete(id);
		if (s.present) announce(s, s.project, "disconnected");
		s.present = false;
	}

	function sweep(): void {
		const t = now();
		for (const [id, s] of sessions) {
			if (s.streams > 0) continue;
			const idle = t - s.lastRequest;
			if (idle >= expireMs) {
				drop(id);
				s.transport.close().catch(() => {});
			} else if (s.present && idle >= idleMs) {
				s.present = false;
				announce(s, s.project, "disconnected");
			}
		}
	}

	function setProject(s: Session, project: Project): void {
		const before = s.project;
		s.project = project;
		if (!s.present) return;
		if (before && sameProject(refOf(before), refOf(project))) return;
		announce(s, before, "disconnected");
		announce(s, project, "connected");
	}

	async function currentWorkspace(id: string | undefined): Promise<string> {
		if (id) return id;
		const all = await workspaces.listWorkspaces();
		const chosen = all.find((w) => w.current) ?? all[0];
		if (!chosen) throw new Error("There is no workspace yet. Ask the user to open the studio once.");
		return chosen.id;
	}

	function describeOpened(project: Project, created: boolean): string {
		const ref = refOf(project);
		const url = projectUrl(ref);
		const tabOpen = studio.tabsWith(ref).length > 0;
		const kind = project.type === "canvas" ? "canvas project" : project.type === "website" ? "website" : "web app";
		return [
			`${created ? "Created and opened" : "Opened"} the ${kind} "${project.name}" (workspace: ${ref.workspaceId}, project: ${ref.projectId}, type: ${project.type}).`,
			`Studio URL: ${url}`,
			tabOpen
				? "Studio tab open: yes. The user watches your changes live."
				: project.type === "canvas"
					? `Studio tab open: no. Design tools run in the studio: ask the user to open ${url} in the browser before you use them.`
					: `Studio tab open: no. Code tools work without it; suggest the user opens ${url} to watch the preview live.`,
			"Next: call vermilion_guide and follow it.",
		].join("\n");
	}

	function guide(s: Session): string {
		const project = s.project;
		const notes = [
			"You're connected to Vermilion over MCP. What follows is the system prompt of Vermilion's built-in agent: follow its workflow, principles and conventions. For you specifically:",
			"- Your client may show these tools with a prefix (for example mcp__vermilion__design_read); the guide uses the plain names.",
			"- Use your own web search tool where the guide mentions web search; tools the guide names that you don't have (such as generate_image) simply aren't available.",
			"- Work on the project only through the design_*, code_* and site_* tools (not your own file tools), so the studio shows every change live.",
		];
		if (!project) {
			return [`# Vermilion guide`, NO_PROJECT, ...notes, "", DESIGN_SYSTEM_PROMPT].join("\n");
		}
		const ref = refOf(project);
		return [
			`# Vermilion guide: the ${project.type} project "${project.name}"`,
			`This session's open project is ${ref.workspaceId}/${ref.projectId} (a ${project.type} project); the user watches at ${projectUrl(ref)}.`,
			...notes,
			...(isCodeProjectType(project.type) ? [`- ${libraryContext(options.useLibrary?.() ?? true)}`] : []),
			"",
			systemPromptFor(project.type),
		].join("\n");
	}

	/** A design tool, in the studio tab that has the session's project open. */
	function callStudio(s: Session): StudioCall {
		return (name, args, signal) => {
			const project = s.project;
			if (!project) throw new Error(NO_PROJECT);
			const ref = refOf(project);
			const tab = studio.tabsWith(ref)[0];
			if (tab === undefined) {
				throw new Error(
					`No studio tab has "${project.name}" open, and design tools run in the studio. Ask the user to open ${projectUrl(ref)} in the browser (and keep the tab open), then try again.`,
				);
			}
			if (studio.agentBusyOn(ref)) throw new Error(AGENT_BUSY);
			return studio.callTab(tab, name, args, signal);
		};
	}

	function createSession(): Session {
		const server = new McpServer({ name: "vermilion", title: "Vermilion", version: options.version }, { instructions: MCP_INSTRUCTIONS });
		const s: Session = {
			publicId: crypto.randomUUID().slice(0, 8),
			server,
			transport: new WebStandardStreamableHTTPServerTransport({
				sessionIdGenerator: () => crypto.randomUUID(),
				onsessioninitialized: (id) => {
					sessions.set(id, s);
				},
				maxRequestBodySize: MAX_BODY_BYTES,
			}),
			project: null,
			lastRequest: now(),
			streams: 0,
			present: true,
		};
		const execute = options.createExecutor(async () => {
			const project = s.project;
			return project ? workspaces.projectFolder(project.workspaceId, project.id) : null;
		}, callStudio(s));
		registerTools(s, execute);
		server.server.onclose = () => {
			const id = s.transport.sessionId;
			if (id) drop(id);
		};
		return s;
	}

	function registerTools(s: Session, execute: ToolExecutor): void {
		const { server } = s;
		server.registerTool(
			"vermilion_list_projects",
			{
				title: "List projects",
				description: "List the user's Vermilion workspaces and their projects (ids, names, types).",
				inputSchema: ListInput,
			},
			async ({ workspace }) => {
				const all = await workspaces.listWorkspaces();
				const shown = workspace ? all.filter((w) => w.id === workspace) : all;
				if (workspace && !shown.length)
					throw new Error(`No workspace "${workspace}". Workspaces: ${all.map((w) => w.id).join(", ") || "none"}.`);
				const lines: string[] = [];
				for (const w of shown) {
					const projects = await workspaces.listProjects(w.id);
					lines.push(
						`Workspace ${w.id}: "${w.name}"${w.current ? " (current)" : ""}, ${projects.length} project${projects.length === 1 ? "" : "s"}`,
					);
					for (const p of projects.slice(0, PROJECTS_LISTED)) lines.push(`  - ${p.id}: "${p.name}", ${p.type}, edited ${p.updatedAt}`);
					if (projects.length > PROJECTS_LISTED) lines.push(`  … and ${projects.length - PROJECTS_LISTED} older ones`);
				}
				lines.push("", "Open one with vermilion_open_project({ workspace, project }), or create one with vermilion_create_project.");
				return text(lines.join("\n"));
			},
		);
		server.registerTool(
			"vermilion_create_project",
			{
				title: "Create project",
				description:
					"Create a project and open it in this session: a canvas design, a website or a web app (Next.js + Tailwind, from a template). Returns its studio URL.",
				inputSchema: CreateInput,
			},
			async (args) => {
				const workspaceId = await currentWorkspace(args.workspace);
				const input =
					args.type === "canvas"
						? { name: args.name, type: args.type, ...(args.size ? { size: args.size } : {}) }
						: { name: args.name, type: args.type, template: args.template ?? (args.type === "website" ? "landing" : "dashboard") };
				const parsed = CreateProject.safeParse(input);
				if (!parsed.success) {
					throw new Error(`Can't create that project: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
				}
				const project = await workspaces.createProject(workspaceId, parsed.data);
				setProject(s, project);
				log(`${clientName(s)} created "${project.name}" over MCP.`);
				return text(describeOpened(project, true));
			},
		);
		server.registerTool(
			"vermilion_open_project",
			{
				title: "Open project",
				description:
					"Open a project in this session: every design_*, code_* and site_* tool then works on it. Returns its studio URL and whether a studio tab shows it.",
				inputSchema: OpenInput,
			},
			async ({ workspace, project: projectId }) => {
				const { project } = await workspaces.projectFolder(workspace, projectId);
				setProject(s, project);
				workspaces.touchProject(workspace, projectId, "opened").catch(() => {});
				return text(describeOpened(project, false));
			},
		);
		server.registerTool(
			"vermilion_guide",
			{
				title: "Vermilion guide",
				description:
					"The full guide for the open project's type: workflow, design principles and code conventions. Call it after opening a project and follow it.",
			},
			async () => text(guide(s)),
		);
		server.registerPrompt(
			"vermilion_guide",
			{ title: "Vermilion guide", description: "How to design and build in Vermilion, for the session's open project." },
			() => ({ messages: [{ role: "user", content: { type: "text", text: guide(s) } }] }),
		);

		for (const tool of [...DESIGN_TOOLS, ...CODE_TOOLS]) {
			server.registerTool(tool.name, { title: tool.label, description: tool.description, inputSchema: tool.input }, async (args, extra) => {
				const project = s.project;
				if (!project && tool.name !== "find_product_images") throw new Error(NO_PROJECT);
				const ref = project ? refOf(project) : null;
				const id = crypto.randomUUID();
				const client = clientName(s);
				const emit = (
					msg: Omit<Extract<ServerMessage, { type: "external_activity" }>, "type" | "project" | "session" | "client" | "id" | "name">,
				) => {
					if (!ref) return;
					const full: ServerMessage = { type: "external_activity", project: ref, session: s.publicId, client, id, name: tool.name, ...msg };
					for (const tab of studio.tabsWith(ref)) studio.send(tab, full);
				};
				emit({ phase: "start", args });
				try {
					const output = await execute(tool.name, args, extra.signal);
					emit({
						phase: "end",
						args,
						isError: false,
						text: clip(output.text),
						...(output.images?.length ? { images: output.images } : {}),
					});
					return toMcpResult(output);
				} catch (err) {
					const message = errorText(err) || `${tool.name} failed.`;
					emit({ phase: "end", args, isError: true, text: clip(message) });
					return { isError: true, content: [{ type: "text", text: message }] };
				}
			});
		}
	}

	async function handle(req: Request): Promise<Response> {
		const origin = req.headers.get("origin");
		if (origin !== null && !options.isAllowedOrigin(origin)) return jsonRpcError(403, "Forbidden origin");
		if (!LOOPBACK_HOST.test(req.headers.get("host") ?? "")) return jsonRpcError(403, "Forbidden host");
		const id = req.headers.get("mcp-session-id");
		if (id) {
			const s = sessions.get(id);
			if (!s) return jsonRpcError(404, "Session not found: start a new MCP session.");
			touch(s);
			if (req.method === "GET") {
				s.streams++;
				req.signal.addEventListener(
					"abort",
					() => {
						s.streams--;
						s.lastRequest = now();
					},
					{ once: true },
				);
			}
			return s.transport.handleRequest(req);
		}
		if (req.method !== "POST") return jsonRpcError(400, "Mcp-Session-Id header required: initialize a session first.");
		const s = createSession();
		await s.server.connect(s.transport);
		const res = await s.transport.handleRequest(req);
		// Not an initialize request: the transport refused it and the session never started.
		if (!s.transport.sessionId) await s.server.close().catch(() => {});
		else log(`${clientName(s)} connected over MCP (${sessions.size} session${sessions.size === 1 ? "" : "s"}).`);
		return res;
	}

	function tabOpenedProject(client: Client, project: ProjectId): void {
		for (const s of sessions.values()) {
			if (s.present && s.project && sameProject(refOf(s.project), project)) announce(s, s.project, "connected", [client]);
		}
	}

	async function close(): Promise<void> {
		clearInterval(timer);
		const all = [...sessions.values()];
		for (const id of [...sessions.keys()]) drop(id);
		await Promise.all(all.map((s) => s.server.close().catch(() => {})));
	}

	return { handle, tabOpenedProject, sweep, sessionCount: () => sessions.size, close };
}
