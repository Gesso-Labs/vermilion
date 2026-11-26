/**
 * Turns the Claude Agent SDK message stream into `AgentEvent`s for the studio and keeps the chat transcript.
 * Pure: no SDK process, no I/O, so it is unit-tested with constructed messages.
 */
import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKResultMessage,
	SDKUserMessage,
	SDKUserMessageReplay,
} from "@anthropic-ai/claude-agent-sdk";
import type { BetaRawMessageStreamEvent } from "@anthropic-ai/sdk/resources/beta/messages/messages.mjs";
import { type AgentEvent, compactArgs, type PromptInput, STUDIO_CONTEXT, summarizeOutput } from "@design-studio/agent-core";
import type { TranscriptItem } from "@design-studio/protocol";
import { plainToolName, toolResultContent } from "./tools.ts";

const RESULT_ERRORS: Record<string, string> = {
	error_max_turns: "The agent stopped: it reached the maximum number of turns.",
	error_max_budget_usd: "The agent stopped: it reached the spending limit.",
	error_during_execution: "The agent stopped because of an error.",
};

export class ConversationMapper {
	readonly transcript: TranscriptItem[] = [];
	/** Tool items still waiting for their result, by tool_use id. */
	private readonly openTools = new Map<string, TranscriptItem>();
	/** Assistant message ids whose text already streamed as deltas (partial messages). */
	private readonly streamed = new Set<string>();
	private assistantOpen = false;
	private running = false;
	private aborting = false;
	private runCost = 0;
	private runTokens = 0;
	/** The query's cumulative cost at the last result; results report running totals. */
	private totalCost = 0;
	private lastError: string | null = null;

	get busy(): boolean {
		return this.running;
	}

	addUser(input: PromptInput): void {
		this.transcript.push({ kind: "user", text: input.text.replace(STUDIO_CONTEXT, ""), images: input.images });
	}

	/** Starts a run unless one is already in progress. */
	startRun(): AgentEvent[] {
		if (this.running) return [];
		this.running = true;
		this.aborting = false;
		this.runCost = 0;
		this.runTokens = 0;
		this.lastError = null;
		return [{ type: "run_start" }];
	}

	/** The user stopped the run: the error result an interrupt produces is expected, not reported. */
	markAborted(): void {
		if (this.running) this.aborting = true;
	}

	/** Ends the run without a result, e.g. because the CLI process exited. */
	endRun(reason: string): AgentEvent[] {
		const events = [...this.closeAssistant(), ...this.finishOpenTools(reason)];
		if (!this.running) return events;
		this.running = false;
		events.push({ type: "run_end", cost: this.runCost, tokens: this.runTokens });
		return events;
	}

	handle(msg: SDKMessage): AgentEvent[] {
		switch (msg.type) {
			case "stream_event":
				return msg.parent_tool_use_id === null ? [...this.startRun(), ...this.handleStream(msg.event)] : [];
			case "assistant":
				return msg.parent_tool_use_id === null ? [...this.startRun(), ...this.handleAssistant(msg)] : [];
			case "user":
				return msg.parent_tool_use_id === null ? this.handleUser(msg) : [];
			case "result":
				return this.handleResult(msg);
			case "auth_status":
				return msg.error ? this.reportError(msg.error) : [];
			case "system":
				switch (msg.subtype) {
					case "api_retry":
						return [
							{
								type: "notice",
								text: `The API returned an error (${msg.error_status ?? msg.error}); retrying (${msg.attempt}/${msg.max_retries})…`,
							},
						];
					case "status":
						return msg.status === "compacting" ? [{ type: "notice", text: "Compacting the conversation to fit the context window…" }] : [];
					case "informational":
						return msg.level === "warning" ? [{ type: "notice", text: msg.content }] : [];
					default:
						return [];
				}
			default:
				return [];
		}
	}

	private handleStream(event: BetaRawMessageStreamEvent): AgentEvent[] {
		switch (event.type) {
			case "message_start":
				this.streamed.add(event.message.id);
				this.assistantOpen = true;
				return [];
			case "content_block_delta":
				if (event.delta.type === "text_delta") return [{ type: "text_delta", delta: event.delta.text }];
				if (event.delta.type === "thinking_delta") return [{ type: "thinking_delta", delta: event.delta.thinking }];
				return [];
			case "message_stop":
				return this.closeAssistant();
			default:
				return [];
		}
	}

	/** The CLI sends one complete assistant message per content block, after that block's stream events. */
	private handleAssistant(msg: SDKAssistantMessage): AgentEvent[] {
		this.assistantOpen = true;
		const blocks = msg.message.content;
		if (msg.error) {
			const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
			return this.reportError(text || `The model returned an error (${msg.error}).`);
		}
		// Without partial messages for this message, its text arrives here whole.
		const streamed = this.streamed.has(msg.message.id);
		const events: AgentEvent[] = [];
		for (const block of blocks) {
			if (block.type === "text" || block.type === "thinking") {
				const text = block.type === "text" ? block.text : block.thinking;
				if (!text.trim()) continue;
				this.transcript.push({ kind: block.type, text });
				if (!streamed) events.push(block.type === "text" ? { type: "text_delta", delta: text } : { type: "thinking_delta", delta: text });
			} else if (block.type === "tool_use") {
				const item: TranscriptItem = {
					kind: "tool",
					id: block.id,
					name: plainToolName(block.name),
					args: compactArgs(block.input),
					status: "running",
				};
				this.transcript.push(item);
				this.openTools.set(block.id, item);
				events.push({ type: "tool_start", id: block.id, name: item.name ?? block.name, args: item.args });
			}
		}
		return events;
	}

	/** User messages from the CLI carry tool results; our own prompts are already in the transcript. */
	private handleUser(msg: SDKUserMessage | SDKUserMessageReplay): AgentEvent[] {
		if ("isReplay" in msg) return [];
		const content = msg.message.content;
		if (typeof content === "string") return [];
		const events: AgentEvent[] = [];
		for (const block of content) {
			if (block.type !== "tool_result") continue;
			events.push(...this.closeAssistant());
			const result = toolResultContent(block.content);
			const { text, images } = summarizeOutput(result.text, result.images);
			const isError = block.is_error === true;
			const item = this.openTools.get(block.tool_use_id);
			this.openTools.delete(block.tool_use_id);
			if (item) Object.assign(item, { status: isError ? "error" : "done", text, images });
			events.push({ type: "tool_end", id: block.tool_use_id, name: item?.name ?? "tool", isError, text, images });
		}
		return events;
	}

	private handleResult(msg: SDKResultMessage): AgentEvent[] {
		const events = [...this.closeAssistant(), ...this.finishOpenTools("The run ended before this tool finished.")];
		// Totals are cumulative for the query; a crashed start may report zeros, which must not reset the baseline.
		if (msg.total_cost_usd >= this.totalCost) {
			this.runCost += msg.total_cost_usd - this.totalCost;
			this.totalCost = msg.total_cost_usd;
		}
		const u = msg.usage;
		this.runTokens += u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;

		const aborted = this.aborting || msg.terminal_reason?.startsWith("aborted") === true;
		if (!aborted) {
			if (msg.subtype === "success") {
				if (msg.is_error) events.push(...this.reportError(msg.result || "The model returned an error."));
			} else {
				events.push(...this.reportError(msg.errors.join("\n") || RESULT_ERRORS[msg.subtype] || `The agent stopped (${msg.subtype}).`));
			}
		}
		// Prompts sent during the turn that the CLI queued instead of folding in: more turns follow in this run.
		if ((msg.queued_turn_count ?? 0) > 0 || !this.running) return events;
		this.running = false;
		events.push({ type: "run_end", cost: this.runCost, tokens: this.runTokens });
		return events;
	}

	/** Adds an error to the transcript and reports it, once per run for repeated messages. */
	reportError(message: string): AgentEvent[] {
		// An API error arrives both as a synthetic assistant message and in the turn's result.
		if (message === this.lastError) return [];
		this.lastError = message;
		this.transcript.push({ kind: "error", text: message });
		return [{ type: "error", message }];
	}

	private closeAssistant(): AgentEvent[] {
		if (!this.assistantOpen) return [];
		this.assistantOpen = false;
		return [{ type: "assistant_end" }];
	}

	private finishOpenTools(text: string): AgentEvent[] {
		const events: AgentEvent[] = [];
		for (const [id, item] of this.openTools) {
			Object.assign(item, { status: "error", text, images: [] });
			events.push({ type: "tool_end", id, name: item.name ?? "tool", isError: true, text, images: [] });
		}
		this.openTools.clear();
		return events;
	}
}
