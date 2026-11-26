/**
 * Connects the configured agent to the studio: starts its session with the design tools, forwards its
 * events to every studio tab and handles the messages the tabs send.
 */
import { mkdir } from "node:fs/promises";
import { type AgentProvider, type AgentSession, errorText, withStudioContext } from "@design-studio/agent-core";
import { DESIGN_SYSTEM_PROMPT, DESIGN_TOOLS } from "@design-studio/design-tools";
import { createToolExecutor } from "@design-studio/design-tools/server";
import { type ClientMessage, PROTOCOL_VERSION, type StateMessage } from "@design-studio/protocol";
import { config } from "../config.ts";
import { providers } from "../providers.ts";
import { broadcast, type Client, callStudio, setActiveClient, settleToolCall } from "./bridge.ts";

export interface Hub {
	provider: AgentProvider;
	/** The provider's detect() detail, e.g. its version. */
	detail: string;
	session: AgentSession;
	/** Everything the chat panel needs to (re)draw itself. */
	state(withTranscript?: boolean): StateMessage;
	/** Handles one message from a studio tab. */
	handleMessage(msg: ClientMessage, from: Client): Promise<void>;
}

async function describeProviders(): Promise<string> {
	const lines = await Promise.all(
		providers.map(async (p) => {
			const status = await p.detect();
			return `  ${p.id.padEnd(8)} ${p.name}: ${status.available ? "available" : "unavailable"}, ${status.detail}`;
		}),
	);
	return lines.join("\n");
}

/** Picks the configured provider and checks it can run, with an error that lists every provider otherwise. */
async function pickProvider(): Promise<{ provider: AgentProvider; detail: string }> {
	const provider = providers.find((p) => p.id === config.agent);
	if (!provider) {
		throw new Error(`Unknown agent "${config.agent}". Pick one with --agent <id> or STUDIO_AGENT:\n${await describeProviders()}`);
	}
	const status = await provider.detect();
	if (!status.available) {
		throw new Error(`${provider.name} isn't available: ${status.detail}\n\nAgents:\n${await describeProviders()}`);
	}
	return { provider, detail: status.detail };
}

export async function startHub(): Promise<Hub> {
	const { provider, detail } = await pickProvider();
	await mkdir(config.workDir, { recursive: true });
	const session = await provider.createSession({
		tools: DESIGN_TOOLS,
		execute: createToolExecutor(callStudio),
		systemPrompt: DESIGN_SYSTEM_PROMPT,
		workDir: config.workDir,
		...(config.modelPattern ? { model: config.modelPattern } : {}),
		...(config.thinking ? { thinking: config.thinking } : {}),
		imageGen: config.imageGen,
	});

	function state(withTranscript = true): StateMessage {
		// The tool list is for the startup log; the studio doesn't need it.
		const { tools: _tools, ...current } = session.state();
		return {
			type: "state",
			protocol: PROTOCOL_VERSION,
			...current,
			...(withTranscript ? { transcript: session.transcript() } : {}),
		};
	}

	session.subscribe((event) => broadcast(event.type === "state_changed" ? state(false) : event));

	async function handleMessage(msg: ClientMessage, from: Client): Promise<void> {
		switch (msg.type) {
			case "tool_result":
				settleToolCall(msg.id, msg.result, msg.error === undefined ? undefined : msg.error || "The studio reported an error.");
				return;
			case "prompt":
				setActiveClient(from);
				// Not awaited: a run lasts as long as the agent works; its progress arrives as events.
				session
					.prompt({ text: withStudioContext(msg.text, msg.context), images: msg.images })
					.catch((err: unknown) => broadcast({ type: "error", message: errorText(err) }));
				return;
			case "abort":
				await session.abort();
				return;
			case "new_chat":
				await session.newChat();
				broadcast(state());
				return;
			case "set_model":
				await session.setModel(msg.provider, msg.id);
				broadcast(state(false));
				return;
			case "set_thinking":
				await session.setThinking(msg.level);
				broadcast(state(false));
				return;
		}
	}

	return { provider, detail, session, state, handleMessage };
}
