/** Creates the omp design session, forwards its events to the studio, and handles studio messages. */
import { type ClientMessage, PROTOCOL_VERSION, type StateMessage } from "@design-studio/protocol";
import { config } from "../config.ts";
import { DESIGN_SYSTEM_PROMPT } from "../prompt.ts";
import { broadcast, type Client, setActiveClient, settleToolCall } from "./bridge.ts";
import type { OmpSdk, ZodLike } from "./omp.ts";
import { createDesignTools } from "./tools.ts";
import { buildTranscript, compactArgs, summarizeResult } from "./transcript.ts";

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function createDesignSession(sdk: OmpSdk, z: ZodLike) {
	await Bun.write(`${config.workDir}/.keep`, "");
	const authStorage = await sdk.discoverAuthStorage();
	const modelRegistry = new sdk.ModelRegistry(authStorage);
	await modelRegistry.refresh();
	if (!modelRegistry.getAvailable().length) {
		throw new Error("No authenticated models found. Run `omp` and log in to a provider (/login) first.");
	}

	const designTools = createDesignTools(z);
	const imageGenTool = config.imageGen ? sdk.imageGenTool : undefined;
	const toolNames = [...designTools.map((t) => t.name), "web_search", "todo", ...(imageGenTool ? [imageGenTool.name] : [])];

	const { session, modelFallbackMessage } = await sdk.createAgentSession({
		cwd: config.workDir,
		authStorage,
		modelRegistry,
		sessionManager: sdk.SessionManager.inMemory(),
		customSystemPrompt: DESIGN_SYSTEM_PROMPT,
		customTools: [...designTools, ...(imageGenTool ? [imageGenTool] : [])],
		toolNames,
		restrictToolNames: true,
		allowRestrictedCustomTools: true,
		enableMCP: false,
		enableLsp: false,
		noContextFiles: true,
		hasUI: false,
		...(config.modelPattern ? { modelPattern: config.modelPattern } : {}),
		...(config.thinking ? { thinkingLevel: config.thinking } : {}),
	});

	let running = false;

	/** Everything the chat panel needs to (re)draw itself. */
	function state(withTranscript = true): StateMessage {
		const m = session.model;
		return {
			type: "state",
			protocol: PROTOCOL_VERSION,
			harness: `omp ${sdk.VERSION ?? ""}`.trim(),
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
			...(withTranscript ? { transcript: buildTranscript(session.messages) } : {}),
		};
	}

	session.subscribe((ev) => {
		switch (ev.type) {
			case "agent_start":
				running = true;
				broadcast({ type: "run_start" });
				break;
			case "agent_end": {
				running = false;
				let cost = 0;
				let tokens = 0;
				for (const m of ev.messages ?? []) {
					if (m.role !== "assistant") continue;
					cost += m.usage?.cost?.total ?? 0;
					tokens += (m.usage?.input ?? 0) + (m.usage?.output ?? 0) + (m.usage?.cacheRead ?? 0);
				}
				broadcast({ type: "run_end", cost, tokens });
				break;
			}
			case "message_update": {
				const a = ev.assistantMessageEvent;
				if (a?.delta === undefined) break;
				if (a.type === "text_delta") broadcast({ type: "text_delta", delta: a.delta });
				else if (a.type === "thinking_delta") broadcast({ type: "thinking_delta", delta: a.delta });
				break;
			}
			case "message_end":
				if (ev.message?.role === "assistant") {
					broadcast({ type: "assistant_end" });
					if (ev.message.stopReason === "error")
						broadcast({ type: "error", message: ev.message.errorMessage ?? "The model returned an error." });
				}
				break;
			case "tool_execution_start":
				if (!ev.toolCallId || !ev.toolName) break;
				broadcast({ type: "tool_start", id: ev.toolCallId, name: ev.toolName, args: compactArgs(ev.args), intent: ev.intent });
				break;
			case "tool_execution_end":
				if (!ev.toolCallId || !ev.toolName) break;
				broadcast({
					type: "tool_end",
					id: ev.toolCallId,
					name: ev.toolName,
					isError: !!ev.isError,
					...summarizeResult(ev.result?.content),
				});
				break;
			case "auto_retry_start":
				broadcast({ type: "notice", text: "The provider returned an error; retrying…" });
				break;
			case "auto_compaction_start":
				broadcast({ type: "notice", text: "Compacting the conversation to fit the context window…" });
				break;
			case "model_changed":
			case "thinking_level_changed":
				broadcast(state(false));
				break;
		}
	});

	/** Handles one message from a studio tab. */
	async function handleMessage(msg: ClientMessage, from: Client) {
		switch (msg.type) {
			case "tool_result":
				settleToolCall(msg.id, msg.result, msg.error === undefined ? undefined : msg.error || "The studio reported an error.");
				return;
			case "prompt": {
				setActiveClient(from);
				const images = msg.images.map((i) => ({ type: "image", ...i }));
				const text = msg.context ? `${msg.text}\n\n<studio_context>\n${msg.context}\n</studio_context>` : msg.text;
				const busy = running || session.isStreaming;
				session
					.prompt(text, { images, expandPromptTemplates: false, runCommands: false, ...(busy ? { streamingBehavior: "steer" } : {}) })
					.catch((err: unknown) => broadcast({ type: "error", message: errorText(err) }));
				return;
			}
			case "abort":
				await session.abort();
				return;
			case "new_chat":
				await session.abort();
				await session.newSession();
				running = false;
				broadcast(state());
				return;
			case "set_model": {
				const model = modelRegistry.find(msg.provider, msg.id);
				if (!model) throw new Error(`Unknown model ${msg.provider}/${msg.id}`);
				await session.setModelTemporary(model);
				broadcast(state(false));
				return;
			}
			case "set_thinking":
				session.setThinkingLevel(msg.level);
				broadcast(state(false));
				return;
		}
	}

	return { session, state, handleMessage, toolNames, modelFallbackMessage };
}
