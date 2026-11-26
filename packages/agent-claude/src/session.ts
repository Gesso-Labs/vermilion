/**
 * One studio conversation on the Claude Agent SDK.
 *
 * A single long-lived `query()` in streaming-input mode carries the whole conversation: each prompt is pushed into
 * its input, so follow-ups keep their context and a prompt sent during a run reaches the running agent (the CLI
 * folds it into the turn between tool calls). The CLI process starts with the first prompt.
 */
import { BUILTIN_TOOL_NAMES, type Options, type Query, query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ContentBlockParam } from "@anthropic-ai/sdk/resources";
import {
	type AgentEvent,
	type AgentSession,
	type AgentSessionState,
	errorText,
	type PromptInput,
	type SessionOptions,
} from "@design-studio/agent-core";
import type { ModelInfo, TranscriptItem } from "@design-studio/protocol";
import { buildEnv } from "./env.ts";
import { InputQueue } from "./input-queue.ts";
import { ConversationMapper } from "./mapper.ts";
import { isThinkingLevel, PROVIDER, THINKING_LEVELS, type ThinkingLevel, thinkingOptions } from "./models.ts";
import { BUILTIN_TOOLS, createStudioServer, MCP_SERVER_NAME, mcpToolName, toolNameNote } from "./tools.ts";

export interface ClaudeSessionConfig {
	apiKey: string;
	/** Claude Agent SDK version, for the harness name. */
	version: string;
	models: ModelInfo[];
	model: string;
	thinking: ThinkingLevel;
	/** Private CLI config directory (see `buildEnv`). */
	configDir: string;
	options: SessionOptions;
}

interface ActiveQuery {
	query: Query;
	input: InputQueue<SDKUserMessage>;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type ImageMediaType = (typeof IMAGE_TYPES)[number];
const isImageMediaType = (type: string): type is ImageMediaType => (IMAGE_TYPES as readonly string[]).includes(type);

/** The SDK user message for a prompt: images first, then the text. Images in formats the API rejects are dropped. */
export function toUserMessage(input: PromptInput): { message: SDKUserMessage; dropped: string[] } {
	const content: ContentBlockParam[] = [];
	const dropped: string[] = [];
	for (const image of input.images) {
		const mediaType = image.mimeType;
		if (isImageMediaType(mediaType)) content.push({ type: "image", source: { type: "base64", media_type: mediaType, data: image.data } });
		else dropped.push(mediaType);
	}
	content.push({ type: "text", text: input.text });
	return { message: { type: "user", message: { role: "user", content }, parent_tool_use_id: null }, dropped };
}

export class ClaudeSession implements AgentSession {
	private readonly config: ClaudeSessionConfig;
	private readonly listeners = new Set<(event: AgentEvent) => void>();
	private readonly systemPrompt: string;
	private readonly builtinAllowed = new Set<string>(BUILTIN_TOOLS);
	private mapper = new ConversationMapper();
	private active: ActiveQuery | null = null;
	private model: string;
	private thinking: ThinkingLevel;
	/** The CLI's id for this conversation, to resume it in a new CLI process. */
	private sessionId: string | undefined;
	/** Resume `sessionId` when the next CLI process starts (after it exited, or to apply changed options). */
	private resumeNext = false;
	/** A model or thinking change the running CLI refused; restart it with the new options once the run ends. */
	private restartWhenIdle = false;
	private stderrTail: string[] = [];

	constructor(config: ClaudeSessionConfig) {
		this.config = config;
		this.model = config.model;
		this.thinking = config.thinking;
		this.systemPrompt = `${config.options.systemPrompt}\n\n${toolNameNote(config.options.tools)}`;
	}

	state(): AgentSessionState {
		return {
			harness: `Claude Agent SDK ${this.config.version}`,
			models: this.config.models,
			model: { provider: PROVIDER, id: this.model },
			thinking: this.thinking,
			thinkingLevels: [...THINKING_LEVELS],
			tools: [...this.config.options.tools.map((t) => t.name), ...BUILTIN_TOOLS],
			imageGen: false,
			busy: this.mapper.busy,
		};
	}

	transcript(): TranscriptItem[] {
		return [...this.mapper.transcript];
	}

	subscribe(listener: (event: AgentEvent) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	async prompt(input: PromptInput): Promise<void> {
		const { message, dropped } = toUserMessage(input);
		if (this.restartWhenIdle && !this.mapper.busy) this.restart();
		this.mapper.addUser(input);
		this.emit(this.mapper.startRun());
		if (dropped.length) {
			this.emit([{ type: "notice", text: `Skipped images the model cannot read (${dropped.join(", ")}); use PNG, JPEG, GIF or WebP.` }]);
		}
		this.ensureQuery().input.push(message);
	}

	async abort(): Promise<void> {
		const active = this.active;
		if (!active || !this.mapper.busy) return;
		this.mapper.markAborted();
		try {
			await active.query.interrupt();
		} catch {
			// The CLI did not take the interrupt: stop its process; the next prompt resumes the conversation.
			this.restart();
			this.emit(this.mapper.endRun("Stopped."));
		}
	}

	async newChat(): Promise<void> {
		this.closeActive();
		this.mapper = new ConversationMapper();
		this.sessionId = undefined;
		this.resumeNext = false;
		this.restartWhenIdle = false;
	}

	async setModel(provider: string, id: string): Promise<void> {
		if (provider !== PROVIDER || !this.config.models.some((m) => m.id === id)) throw new Error(`Unknown model ${provider}/${id}`);
		this.model = id;
		await this.applyLive((q) => q.setModel(id));
		this.emit([{ type: "state_changed" }]);
	}

	async setThinking(level: string): Promise<void> {
		if (!isThinkingLevel(level)) throw new Error(`Unknown thinking level "${level}" (use ${THINKING_LEVELS.join(", ")})`);
		this.thinking = level;
		await this.applyLive(async (q) => {
			await q.setMaxThinkingTokens(level === "off" ? 0 : null, level === "off" ? undefined : "summarized");
			await q.applyFlagSettings({ effortLevel: level === "off" || level === "auto" ? null : level });
		});
		this.emit([{ type: "state_changed" }]);
	}

	async dispose(): Promise<void> {
		this.closeActive();
		this.listeners.clear();
	}

	private emit(events: AgentEvent[]): void {
		for (const event of events) {
			for (const listener of this.listeners) {
				try {
					listener(event);
				} catch (err) {
					console.error("[agent-claude] event listener failed:", err);
				}
			}
		}
	}

	/** Every option of a CLI process; see the README for why each isolation setting is there. */
	private queryOptions(): Options {
		const { options, apiKey, configDir } = this.config;
		const resume = this.resumeNext ? this.sessionId : undefined;
		this.resumeNext = false;
		return {
			cwd: options.workDir,
			env: buildEnv(apiKey, configDir),
			// No user, project or local settings files: no hooks, permissions, CLAUDE.md, plugins or apiKeyHelper.
			settingSources: [],
			strictMcpConfig: true,
			mcpServers: { [MCP_SERVER_NAME]: createStudioServer(options.tools, options.execute) },
			mcpServersDelivery: "initialize",
			// Built-ins: only web search and the todo list. Everything else is removed from the model's context.
			tools: [...BUILTIN_TOOLS],
			disallowedTools: BUILTIN_TOOL_NAMES.filter((name) => !this.builtinAllowed.has(name)),
			skills: [],
			// The allowed tools run without asking; anything else is denied instead of prompting.
			allowedTools: [...BUILTIN_TOOLS, ...options.tools.map((t) => mcpToolName(t.name))],
			permissionMode: "dontAsk",
			permissionPrompts: "none",
			// Replaces Claude Code's default coding prompt entirely.
			systemPrompt: this.systemPrompt,
			model: this.model,
			...thinkingOptions(this.thinking),
			includePartialMessages: true,
			// Prompt text is never expanded as slash commands or @file mentions.
			verbatimPrompts: true,
			...(resume ? { resume } : {}),
			stderr: (data) => {
				this.stderrTail = [...this.stderrTail, ...data.split(/\r?\n/).filter(Boolean)].slice(-10);
			},
		};
	}

	private ensureQuery(): ActiveQuery {
		if (this.active) return this.active;
		const input = new InputQueue<SDKUserMessage>();
		const active: ActiveQuery = { query: query({ prompt: input, options: this.queryOptions() }), input };
		this.active = active;
		this.stderrTail = [];
		void this.consume(active);
		return active;
	}

	private async consume(active: ActiveQuery): Promise<void> {
		let failure: string | undefined;
		try {
			for await (const msg of active.query) {
				if (this.active !== active) return;
				this.onMessage(active, msg);
			}
		} catch (err) {
			failure = errorText(err);
		}
		if (this.active !== active) return;
		// The CLI process ended on its own. Keep the conversation: the next prompt resumes it in a new process.
		this.closeActive();
		this.resumeNext = this.sessionId !== undefined;
		const stderr = this.stderrTail.length ? `\n${this.stderrTail.join("\n")}` : "";
		const message = `The Claude Agent process stopped${failure ? `: ${failure}` : "."}${stderr}`;
		this.emit([...this.mapper.reportError(message), ...this.mapper.endRun("The Claude Agent process stopped.")]);
	}

	private onMessage(active: ActiveQuery, msg: SDKMessage): void {
		if (msg.type === "system" && msg.subtype === "init") {
			this.sessionId = msg.session_id;
			// Belt and braces for the API-key-only rule: never run on any other credential (e.g. a claude.ai login).
			if (msg.apiKeySource !== "ANTHROPIC_API_KEY") {
				this.closeActive();
				this.sessionId = undefined;
				const message = `Stopped: the Claude Agent is not using your ANTHROPIC_API_KEY (credential source: ${msg.apiKeySource}).`;
				this.emit([...this.mapper.reportError(message), ...this.mapper.endRun("Stopped.")]);
				return;
			}
		}
		if (this.active === active) this.emit(this.mapper.handle(msg));
	}

	/** Applies a model or thinking change to the running CLI; otherwise the next CLI process starts with it. */
	private async applyLive(change: (q: Query) => Promise<unknown>): Promise<void> {
		const active = this.active;
		if (!active) return;
		try {
			await change(active.query);
		} catch {
			if (this.mapper.busy) {
				this.restartWhenIdle = true;
				this.emit([{ type: "notice", text: "The change applies from your next message." }]);
			} else this.restart();
		}
	}

	/** Stops the CLI process; the next prompt starts a new one that resumes this conversation with current options. */
	private restart(): void {
		this.closeActive();
		this.restartWhenIdle = false;
		this.resumeNext = this.sessionId !== undefined;
	}

	private closeActive(): void {
		const active = this.active;
		if (!active) return;
		this.active = null;
		active.input.close();
		active.query.close();
	}
}
