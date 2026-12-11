/**
 * The contract every AI agent adapter implements (omp, Claude Agent, …).
 *
 * The agent server only talks to agents through this interface: it hands an adapter the design tools
 * and a way to execute them, and turns the adapter's event stream into protocol messages for the studio.
 * Adding support for another agent means implementing `AgentProvider`; nothing else changes.
 */
import type { AgentInfo, ImageData, ModelInfo, ToolOutput, TranscriptItem } from "@design-studio/protocol";
import type { z } from "zod";

/** A tool the agent can call. Schemas are zod v4 objects; adapters convert them to their SDK's format. */
export interface AgentTool {
	name: string;
	/** Short human label shown while the tool runs. */
	label: string;
	/** What the tool does, written for the model. */
	description: string;
	input: z.ZodObject;
}

/** Runs a tool call for an adapter. Rejects with an Error whose message the model should see. */
export type ToolExecutor = (name: string, args: unknown, signal: AbortSignal | undefined) => Promise<ToolOutput>;

/** What an adapter reports while it works. The agent server forwards these to the studio. */
export type AgentEvent =
	| { type: "run_start" }
	| { type: "run_end"; cost: number; tokens: number }
	| { type: "text_delta"; delta: string }
	| { type: "thinking_delta"; delta: string }
	| { type: "assistant_end" }
	| { type: "tool_start"; id: string; name: string; args: unknown; intent?: string }
	/**
	 * The model is still writing this tool call (its arguments stream in); repeated as it grows, then `tool_start`.
	 * `args` are the arguments so far (compacted), `lines` the line count of the longest text argument.
	 */
	| { type: "tool_draft"; id: string; name: string; args: unknown; lines: number }
	| { type: "tool_end"; id: string; name: string; isError: boolean; text: string; images: ImageData[] }
	| { type: "notice"; text: string }
	| { type: "error"; message: string }
	/** The model, thinking level or other state changed; the server re-sends the session state. */
	| { type: "state_changed" };

export interface AgentSessionState {
	/** Display name of the agent and its version, e.g. "omp 19.1.1" or "Claude Agent SDK 0.3". */
	harness: string;
	models: ModelInfo[];
	model: { provider: string; id: string } | null;
	thinking: string;
	thinkingLevels: string[];
	/** Whether the agent can generate images. */
	imageGen: boolean;
	/** Names of every tool the agent can call: the design tools plus the agent's own built-ins (web search, todo, …). */
	tools: string[];
	busy: boolean;
}

export interface PromptInput {
	/** The user's text, including any studio context block (see `withStudioContext`). */
	text: string;
	images: ImageData[];
}

export interface AgentSession {
	state(): AgentSessionState;
	/** The conversation so far, for redrawing the chat panel. */
	transcript(): TranscriptItem[];
	subscribe(listener: (event: AgentEvent) => void): () => void;
	/** Starts a run, or steers the current run when one is already in progress. */
	prompt(input: PromptInput): Promise<void>;
	abort(): Promise<void>;
	/** Clears the conversation. */
	newChat(): Promise<void>;
	setModel(provider: string, id: string): Promise<void>;
	setThinking(level: string): Promise<void>;
	dispose(): Promise<void>;
}

/** Secrets the user saved for the agents in the agent server's per-user config. An adapter's own environment variables win. */
export interface ProviderContext {
	apiKeys: { anthropic?: string };
}

export interface SessionOptions {
	tools: AgentTool[];
	execute: ToolExecutor;
	systemPrompt: string;
	/** An empty working directory for the session, so no project context leaks into the agent. */
	workDir: string;
	/**
	 * Where this conversation is kept across server restarts (the project's `.vermilion/chat` folder): the adapter
	 * stores the session there and resumes it, so the model keeps its context. Without it the session lives in memory.
	 */
	chatDir?: string;
	/** The user's saved secrets. */
	context: ProviderContext;
	/** Model selector (adapter-specific pattern or id). */
	model?: string;
	thinking?: string;
	/** Let the agent generate images when it can. */
	imageGen?: boolean;
}

export interface ProviderStatus {
	available: boolean;
	/** A version when available, otherwise what the user must do (install, log in, set a key). */
	detail: string;
	/** The API key the agent needs from the user, if any, and whether one is present. */
	apiKey?: NonNullable<AgentInfo["apiKey"]> & {
		/** Where the key in use comes from: the environment wins over a saved key. */
		source: "env" | "saved" | null;
	};
}

export interface AgentProvider {
	/** Stable id used in config, e.g. "omp" or "claude". */
	id: string;
	/** Name shown to users, e.g. "omp" or "Claude Agent". */
	name: string;
	/** One short line for people choosing an agent. */
	description: string;
	/** Whether the agent can run. Never throws; failures are reported as unavailable. */
	detect(context: ProviderContext): Promise<ProviderStatus>;
	createSession(options: SessionOptions): Promise<AgentSession>;
}

// ---------- Shared helpers for adapters ----------

/** The studio context block appended to prompts. It is model context, so transcripts hide it. */
export const STUDIO_CONTEXT = /\n*<studio_context>[\s\S]*?<\/studio_context>\s*$/;

export function withStudioContext(text: string, context: string | undefined): string {
	return context ? `${text}\n\n<studio_context>\n${context}\n</studio_context>` : text;
}

/** Shortens long strings (whole-artboard HTML) for display only; the model still gets the full arguments. */
export function compactArgs(args: unknown): unknown {
	if (typeof args === "string") return args.length > 1500 ? `${args.slice(0, 1500)}… (${args.length} chars)` : args;
	if (Array.isArray(args)) return args.map(compactArgs);
	if (args && typeof args === "object") return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, compactArgs(v)]));
	return args;
}

/** Caps a tool result for the chat panel: at most 4000 characters of text and 4 images. */
export function summarizeOutput(text: string, images: ImageData[]): { text: string; images: ImageData[] } {
	return { text: text.length > 4000 ? `${text.slice(0, 4000)}…` : text, images: images.slice(0, 4) };
}

/** Lines of the longest string in a tool call's arguments (the file being written), for "Writing Hero.tsx · 214 lines". */
export function draftLines(args: unknown): number {
	let most = 0;
	const visit = (v: unknown): void => {
		if (typeof v === "string") {
			if (v.length) most = Math.max(most, v.split("\n").length);
		} else if (Array.isArray(v)) v.forEach(visit);
		else if (v && typeof v === "object") Object.values(v).forEach(visit);
	};
	visit(args);
	return most;
}

/** How often an adapter forwards a growing tool call (`tool_draft`). */
export const DRAFT_INTERVAL_MS = 250;

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
