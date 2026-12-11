/** An omp agent session behind the adapter-neutral `AgentSession` interface. */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { AgentEvent, AgentSession, AgentSessionState, SessionOptions } from "@design-studio/agent-core";
import { compactArgs, DRAFT_INTERVAL_MS, draftLines } from "@design-studio/agent-core";
import type { OmpMessage, OmpModelRegistry, OmpSdk, SessionEvent } from "./sdk.ts";
import { toOmpTool } from "./tools.ts";
import { buildTranscript, summarizeResult } from "./transcript.ts";

/** omp's built-in tools the design agent keeps (planning and research). */
const BUILTIN_TOOLS = ["web_search", "todo"];

/** The file in a chat folder naming the conversation's current omp session file (new chats start new files). */
const POINTER = "current";

/** The session file of the conversation kept in `chatDir`: the one `current` names, else a new one it then names. */
export async function currentSessionFile(chatDir: string): Promise<string> {
	await mkdir(chatDir, { recursive: true });
	const pointer = Bun.file(path.join(chatDir, POINTER));
	const name = (await pointer.exists()) ? (await pointer.text()).trim() : "";
	if (name && path.basename(name) === name) return path.join(chatDir, name);
	const fresh = `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`;
	await Bun.write(pointer, fresh);
	return path.join(chatDir, fresh);
}

/** The tool call a streaming `toolcall_start`/`toolcall_delta` event is about, with its arguments so far. */
function draftOf(a: NonNullable<SessionEvent["assistantMessageEvent"]>) {
	if (a.type !== "toolcall_start" && a.type !== "toolcall_delta") return undefined;
	const block = a.contentIndex === undefined ? undefined : a.partial?.content?.[a.contentIndex];
	if (block?.type !== "toolCall" || !block.id || !block.name) return undefined;
	return { id: block.id, name: block.name, args: block.arguments };
}

export async function createOmpSession(
	sdk: OmpSdk,
	authStorage: unknown,
	modelRegistry: OmpModelRegistry,
	options: SessionOptions,
): Promise<AgentSession> {
	const designTools = options.tools.map((t) => toOmpTool(t, options.execute));
	const imageGenTool = options.imageGen ? sdk.imageGenTool : undefined;
	const toolNames = [...designTools.map((t) => t.name), ...BUILTIN_TOOLS, ...(imageGenTool ? [imageGenTool.name] : [])];

	// With a chat folder the conversation lives in a session file there, so it survives restarts with its model context.
	const sessionManager = options.chatDir
		? await sdk.SessionManager.open(await currentSessionFile(options.chatDir), options.chatDir, undefined, {
				initialCwd: options.workDir,
				// The user's own terminal `omp --continue` must not resume a studio conversation.
				suppressBreadcrumb: true,
			})
		: sdk.SessionManager.inMemory();
	const { session, modelFallbackMessage } = await sdk.createAgentSession({
		cwd: options.workDir,
		authStorage,
		modelRegistry,
		sessionManager,
		customSystemPrompt: options.systemPrompt,
		customTools: [...designTools, ...(imageGenTool ? [imageGenTool] : [])],
		toolNames,
		restrictToolNames: true,
		allowRestrictedCustomTools: true,
		enableMCP: false,
		enableLsp: false,
		noContextFiles: true,
		hasUI: false,
		...(options.model ? { modelPattern: options.model } : {}),
		...(options.thinking ? { thinkingLevel: options.thinking } : {}),
	});
	if (modelFallbackMessage) console.warn(`omp: ${modelFallbackMessage}`);

	let running = false;
	/** The assistant message being streamed (not in `session.messages` until it ends). */
	let streaming: OmpMessage | null = null;
	/** When each streaming tool call was last forwarded as a draft. */
	const drafted = new Map<string, number>();
	const listeners = new Set<(event: AgentEvent) => void>();
	const emit = (event: AgentEvent) => {
		for (const listener of listeners) listener(event);
	};

	function toAgentEvent(ev: SessionEvent): AgentEvent | AgentEvent[] | undefined {
		switch (ev.type) {
			case "agent_start":
				running = true;
				return { type: "run_start" };
			case "agent_end": {
				running = false;
				drafted.clear();
				let cost = 0;
				let tokens = 0;
				for (const m of ev.messages ?? []) {
					if (m.role !== "assistant") continue;
					cost += m.usage?.cost?.total ?? 0;
					tokens += (m.usage?.input ?? 0) + (m.usage?.output ?? 0) + (m.usage?.cacheRead ?? 0);
				}
				return { type: "run_end", cost, tokens };
			}
			case "message_update": {
				const a = ev.assistantMessageEvent;
				if (!a) return undefined;
				const draft = draftOf(a);
				if (draft) {
					// Forwarded at once when it starts, then at most every DRAFT_INTERVAL_MS while its arguments grow.
					const last = drafted.get(draft.id);
					const now = Date.now();
					if (last !== undefined && now - last < DRAFT_INTERVAL_MS) return undefined;
					drafted.set(draft.id, now);
					return { type: "tool_draft", ...draft, args: compactArgs(draft.args), lines: draftLines(draft.args) };
				}
				if (a.delta === undefined) return undefined;
				if (a.type === "text_delta") return { type: "text_delta", delta: a.delta };
				if (a.type === "thinking_delta") return { type: "thinking_delta", delta: a.delta };
				return undefined;
			}
			case "message_end":
				if (ev.message?.role !== "assistant") return undefined;
				if (ev.message.stopReason === "error") {
					return [{ type: "assistant_end" }, { type: "error", message: ev.message.errorMessage ?? "The model returned an error." }];
				}
				return { type: "assistant_end" };
			case "tool_execution_start":
				if (!ev.toolCallId || !ev.toolName) return undefined;
				return { type: "tool_start", id: ev.toolCallId, name: ev.toolName, args: compactArgs(ev.args), intent: ev.intent };
			case "tool_execution_end":
				if (!ev.toolCallId || !ev.toolName) return undefined;
				return { type: "tool_end", id: ev.toolCallId, name: ev.toolName, isError: !!ev.isError, ...summarizeResult(ev.result?.content) };
			case "auto_retry_start":
				return { type: "notice", text: "The provider returned an error; retrying…" };
			case "auto_compaction_start":
				return { type: "notice", text: "Compacting the conversation to fit the context window…" };
			case "model_changed":
			case "thinking_level_changed":
				return { type: "state_changed" };
			default:
				return undefined;
		}
	}

	session.subscribe((ev) => {
		if ((ev.type === "message_start" || ev.type === "message_update") && ev.message?.role === "assistant") streaming = ev.message;
		else if (ev.type === "message_end" || ev.type === "agent_end") streaming = null;
		const mapped = toAgentEvent(ev);
		if (!mapped) return;
		for (const event of Array.isArray(mapped) ? mapped : [mapped]) emit(event);
	});

	const harness = `omp ${sdk.VERSION ?? ""}`.trim();

	return {
		state(): AgentSessionState {
			const m = session.model;
			return {
				harness,
				models: modelRegistry.getAvailable().map((x) => ({
					provider: x.provider,
					id: x.id,
					name: x.name ?? x.id,
					vision: Array.isArray(x.input) ? x.input.includes("image") : true,
				})),
				model: m ? { provider: m.provider, id: m.id } : null,
				thinking: session.thinkingLevel ?? "auto",
				thinkingLevels: ["auto", "off", ...session.getAvailableThinkingLevels()],
				imageGen: !!imageGenTool,
				busy: running,
				tools: toolNames,
			};
		},
		// Mid-run the chat ends with what streams right now, so a tab that opens then shows it.
		transcript: () => buildTranscript(streaming ? [...session.messages, streaming] : session.messages),
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		async prompt({ text, images }) {
			const busy = running || session.isStreaming;
			await session.prompt(text, {
				images: images.map((i) => ({ type: "image", ...i })),
				expandPromptTemplates: false,
				runCommands: false,
				...(busy ? { streamingBehavior: "steer" } : {}),
			});
		},
		abort: () => session.abort(),
		async newChat() {
			await session.abort();
			await session.newSession();
			running = false;
			// The next start resumes the new conversation, not the old one.
			if (options.chatDir && session.sessionFile) await Bun.write(path.join(options.chatDir, POINTER), path.basename(session.sessionFile));
		},
		async setModel(provider, id) {
			const model = modelRegistry.find(provider, id);
			if (!model) throw new Error(`Unknown model ${provider}/${id}`);
			await session.setModelTemporary(model);
		},
		async setThinking(level) {
			session.setThinkingLevel(level);
		},
		async dispose() {
			listeners.clear();
			await session.dispose();
		},
	};
}
