/**
 * The message protocol between the studio (browser) and the agent server, over one WebSocket.
 *
 * Both sides validate what they receive with these schemas. Bump PROTOCOL_VERSION on any breaking
 * change; the server reports it in every `state` message and the studio refuses a mismatch.
 */
import { z } from "zod";

export const PROTOCOL_VERSION = 6;

export const ImageData = z.object({
	/** Base64 without the `data:` prefix. */
	data: z.string(),
	mimeType: z.string().startsWith("image/"),
});
export type ImageData = z.infer<typeof ImageData>;

/** What a design tool returns after running in the studio. */
export const ToolOutput = z.object({
	text: z.string(),
	images: z.array(ImageData).optional(),
	details: z.unknown().optional(),
});
export type ToolOutput = z.infer<typeof ToolOutput>;

// ---------- Studio → server ----------

export const ClientMessage = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("prompt"),
		text: z.string(),
		images: z.array(ImageData).max(20).default([]),
		/** Studio context (artboard, selection) appended to the prompt for the model only. */
		context: z.string().optional(),
	}),
	z.object({ type: z.literal("abort") }),
	z.object({ type: z.literal("new_chat") }),
	z.object({ type: z.literal("set_model"), provider: z.string(), id: z.string() }),
	z.object({ type: z.literal("set_thinking"), level: z.string() }),
	/** Switch to another agent (AgentInfo.id). The server ends the current session and starts the new one. */
	z.object({ type: z.literal("set_agent"), id: z.string().min(1) }),
	/**
	 * Save (or, with null, remove) an API key on the agent server's machine, then re-check every agent.
	 * Keys never come back to the studio; only `AgentInfo.apiKey.set` does.
	 */
	z.object({ type: z.literal("set_api_key"), provider: z.literal("anthropic"), key: z.string().trim().min(1).max(512).nullable() }),
	/** Re-check which agents are installed and logged in. */
	z.object({ type: z.literal("refresh_agents") }),
	/** Whether the agent uses the skill library on its own (saved on the server, for every tab and project). */
	z.object({ type: z.literal("set_use_library"), on: z.boolean() }),
	/**
	 * The project the studio tab has open (null: none). Code tools (code_*, site_*) work on this project;
	 * design tools (design_*) need a canvas project. Sent on connect and whenever the tab opens another project.
	 */
	z.object({
		type: z.literal("set_project"),
		project: z
			.object({
				workspaceId: z.string().min(1).max(80),
				projectId: z.string().min(1).max(80),
				type: z.enum(["canvas", "website", "app"]),
			})
			.nullable(),
	}),
	/** The studio's answer to a `tool_call`. */
	z.object({
		type: z.literal("tool_result"),
		id: z.string(),
		result: ToolOutput.optional(),
		error: z.string().optional(),
	}),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- Server → studio ----------

export const ModelInfo = z.object({
	provider: z.string(),
	id: z.string(),
	name: z.string(),
	/** Whether the model accepts images (it can see its own renders). */
	vision: z.boolean(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

/** Repeated here (not imported) so the protocol stays independent of @design-studio/workspace. */
const ProjectRefShape = z.object({ workspaceId: z.string(), projectId: z.string() });

export const TranscriptItem = z.object({
	kind: z.enum(["user", "text", "thinking", "tool", "error"]),
	text: z.string().optional(),
	images: z.array(ImageData).optional(),
	id: z.string().optional(),
	name: z.string().optional(),
	args: z.unknown().optional(),
	intent: z.string().optional(),
	status: z.enum(["running", "done", "error"]).optional(),
	/** Tool calls: when the call started and ended (epoch ms), when the server saw it; absent after a restart. */
	startedAt: z.number().optional(),
	endedAt: z.number().optional(),
});
export type TranscriptItem = z.infer<typeof TranscriptItem>;

/** An agent the server can run, and whether it's ready. */
export const AgentInfo = z.object({
	/** Stable id, e.g. "omp" or "claude". */
	id: z.string(),
	/** Display name, e.g. "omp" or "Claude Agent". */
	name: z.string(),
	/** One line describing the agent for people choosing one. */
	description: z.string(),
	available: z.boolean(),
	/** Version when available; otherwise what the user must do (install, log in, add a key). */
	detail: z.string(),
	/** Which API key the agent needs from the user, if any. */
	apiKey: z
		.object({
			provider: z.literal("anthropic"),
			/** A key is saved on the server (or set in its environment). */
			set: z.boolean(),
			/** Where to get one. */
			url: z.string(),
		})
		.optional(),
});
export type AgentInfo = z.infer<typeof AgentInfo>;

export const StateMessage = z.object({
	type: z.literal("state"),
	protocol: z.number().int(),
	/** The agent the session runs on, or null when none is running yet (first run, or it isn't available). */
	agent: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** Every agent the server knows, with its status. */
	agents: z.array(AgentInfo),
	harness: z.string(),
	models: z.array(ModelInfo),
	model: z.object({ provider: z.string(), id: z.string() }).nullable(),
	thinking: z.string(),
	thinkingLevels: z.array(z.string()),
	imageGen: z.boolean(),
	/** The agent uses the skill library on its own (absent: on). Without it, only when a prompt asks for a skill. */
	useLibrary: z.boolean().optional(),
	busy: z.boolean(),
	/** Present when the whole chat should be redrawn (connect, new chat). Mid-run it ends with what streams right now. */
	transcript: z.array(TranscriptItem).optional(),
	/** The project this tab's chat belongs to (null: a tab without a project). Absent before the tab announced one. */
	project: ProjectRefShape.nullable().optional(),
	/**
	 * The run in progress in this tab's project, so a tab that opens (or reloads) mid-run shows what the agent is doing
	 * and for how long. Times are the server's epoch ms. Absent when idle.
	 */
	run: z
		.object({
			startedAt: z.number(),
			/** Since the run started or its latest step ended, for the "Thinking… 4 s" / "Working… 4 s" counter. */
			quietSince: z.number(),
			/** The transcript's last item is still streaming (thinking or text), since then. */
			live: z.object({ kind: z.enum(["thinking", "text"]), startedAt: z.number() }).nullable(),
			/** Tool calls the model is still writing (see `tool_draft`), not run yet. */
			drafts: z.array(z.object({ id: z.string(), name: z.string(), args: z.unknown(), lines: z.number().int(), startedAt: z.number() })),
		})
		.optional(),
	/** Other projects the agent is working in right now (each project has its own conversation and runs). */
	elsewhere: z.array(ProjectRefShape.extend({ name: z.string() })).optional(),
});
export type StateMessage = z.infer<typeof StateMessage>;

/**
 * Live updates for an open website project. The server watches the project folder (ignoring node_modules,
 * .next, .git and .vermilion), batches changes for ~150 ms and pushes them to every tab with that project open.
 */
export const ProjectEvent = z.object({
	type: z.literal("project_event"),
	project: ProjectRefShape,
	event: z.discriminatedUnion("kind", [
		/** Files were created, changed or removed (POSIX paths relative to the project). `by: "agent"` when an agent code tool did it. */
		z.object({
			kind: z.literal("files"),
			added: z.array(z.string()),
			changed: z.array(z.string()),
			removed: z.array(z.string()),
			by: z.enum(["agent", "user", "external"]),
		}),
		/** The route list changed (a page file was added, renamed or removed). */
		z.object({ kind: z.literal("pages"), pages: z.array(z.object({ route: z.string(), file: z.string() })) }),
		/** The dev server's state changed (same shape as the workspace API's DevServer, minus the log). */
		z.object({
			kind: z.literal("dev"),
			state: z.enum(["stopped", "installing", "starting", "running", "failed"]),
			url: z.string().nullable(),
			error: z.string().nullable(),
		}),
		/**
		 * The dev server's compiler: "compiling" while Next rebuilds after a change, "ok" when the latest build
		 * succeeded, "error" with the first error (and its file/line when the compiler reported one).
		 */
		z.object({
			kind: z.literal("compile"),
			state: z.enum(["compiling", "ok", "error"]),
			message: z.string().nullable(),
			file: z.string().nullable(),
			line: z.number().int().nullable(),
		}),
		/** New lines of dev-server output (for the log drawer), at most 50 per event. */
		z.object({ kind: z.literal("log"), lines: z.array(z.string()).max(50) }),
	]),
});
export type ProjectEvent = z.infer<typeof ProjectEvent>;

/** Longest `text` an `external_activity` end carries; the server cuts longer tool results. */
export const EXTERNAL_TEXT_LIMIT = 2000;

/**
 * A tool call by an outside agent (Claude Code, Cursor, Codex, … connected over MCP) in a project; sent only to the
 * tabs that have that project open. `client` is the agent's display name ("Claude Code"; "An outside agent" when unknown).
 */
export const ExternalActivity = z.object({
	type: z.literal("external_activity"),
	project: ProjectRefShape,
	/** The outside agent's MCP session (opaque); two sessions of the same agent have different ids. */
	session: z.string(),
	client: z.string(),
	phase: z.enum(["start", "end"]),
	/** The same id on a call's start and end. */
	id: z.string(),
	/** Tool name, e.g. "code_write_file". */
	name: z.string(),
	args: z.unknown(),
	/** End only: the call failed. */
	isError: z.boolean().optional(),
	/** End only: the tool's result or error, at most EXTERNAL_TEXT_LIMIT characters. */
	text: z.string().max(EXTERNAL_TEXT_LIMIT).optional(),
	/** End only: images the tool returned (renders, screenshots). */
	images: z.array(ImageData).optional(),
});
export type ExternalActivity = z.infer<typeof ExternalActivity>;

/** An outside agent's MCP session opened (or left) a project; sent only to the tabs that have that project open. */
export const ExternalSession = z.object({
	type: z.literal("external_session"),
	project: ProjectRefShape,
	/** The MCP session (opaque), so a tab can track several sessions of the same agent. */
	session: z.string(),
	client: z.string(),
	state: z.enum(["connected", "disconnected"]),
});
export type ExternalSession = z.infer<typeof ExternalSession>;

export const ServerMessage = z.discriminatedUnion("type", [
	StateMessage,
	/** Asks the studio to run a design tool; answered with a `tool_result`. */
	z.object({ type: z.literal("tool_call"), id: z.string(), name: z.string(), args: z.unknown() }),
	z.object({ type: z.literal("run_start") }),
	/** A prompt another tab of the same project sent (the sender shows its own right away). */
	z.object({ type: z.literal("user_message"), text: z.string(), images: z.array(ImageData) }),
	/**
	 * A tool call the model is still writing (its arguments stream in): shown as a running step before it runs.
	 * Repeated as it grows; `lines` counts the lines of its longest text argument (a file being written). `tool_start`
	 * with the same id follows once the call is complete.
	 */
	z.object({ type: z.literal("tool_draft"), id: z.string(), name: z.string(), args: z.unknown(), lines: z.number().int() }),
	z.object({ type: z.literal("run_end"), cost: z.number(), tokens: z.number() }),
	z.object({ type: z.literal("text_delta"), delta: z.string() }),
	z.object({ type: z.literal("thinking_delta"), delta: z.string() }),
	z.object({ type: z.literal("assistant_end") }),
	z.object({
		type: z.literal("tool_start"),
		id: z.string(),
		name: z.string(),
		args: z.unknown(),
		intent: z.string().optional(),
	}),
	z.object({
		type: z.literal("tool_end"),
		id: z.string(),
		name: z.string(),
		isError: z.boolean(),
		text: z.string(),
		images: z.array(ImageData),
	}),
	z.object({ type: z.literal("notice"), text: z.string() }),
	z.object({ type: z.literal("error"), message: z.string() }),
	/** Live changes in the project the tab has open (see `set_project`); sent only to tabs that have it open. */
	ProjectEvent,
	/** An outside agent's tool call in the tab's project. */
	ExternalActivity,
	/** An outside agent connected to (or left) the tab's project. */
	ExternalSession,
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/** Human-readable summary of a schema failure, for error replies. */
export function describeIssues(error: z.ZodError): string {
	return error.issues.map((i) => `${i.path.join(".") || "message"}: ${i.message}`).join("; ");
}
