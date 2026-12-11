/* The agent connection's observable snapshot (StudioApi.agent) and its pure transitions. DOM-free so it is
   unit-testable: agent-panel.ts feeds it server messages and connection changes. */
import { PROTOCOL_VERSION, type ServerMessage } from "@design-studio/protocol";
import { z } from "zod";
import type { AgentConnection, AgentSnapshot, Store } from "../api";
import { createStore, jsonEqual } from "../store";

export const INITIAL_AGENT_SNAPSHOT: AgentSnapshot = Object.freeze({
	connection: "connecting",
	agent: null,
	agents: [],
	harness: "",
	models: [],
	model: null,
	thinking: "",
	thinkingLevels: [],
	useLibrary: true,
	busy: false,
	pending: null,
	error: null,
	outsideAgents: [],
});

export type AgentEvent =
	| { type: "connection"; connection: AgentConnection }
	| { type: "pending"; pending: AgentSnapshot["pending"] }
	| ServerMessage;

/**
 * Applies a patch, keeping the previous reference for every field that didn't change structurally.
 * Returns `prev` itself when nothing changed, so subscribers aren't notified needlessly.
 */
function patch(prev: AgentSnapshot, changes: Partial<AgentSnapshot>): AgentSnapshot {
	let next: AgentSnapshot | null = null;
	for (const key of Object.keys(changes) as (keyof AgentSnapshot)[]) {
		const value = changes[key];
		if (value === undefined || jsonEqual(prev[key], value)) continue;
		next ??= { ...prev };
		Object.assign(next, { [key]: value });
	}
	return next ? Object.freeze(next) : prev;
}

/** The next snapshot after an event (pure). */
export function reduceAgent(prev: AgentSnapshot, event: AgentEvent): AgentSnapshot {
	switch (event.type) {
		case "connection": {
			if (event.connection === "online") return patch(prev, { connection: "online" });
			// A dropped connection loses any run and any in-flight request.
			return patch(prev, { connection: event.connection, busy: false, pending: null, outsideAgents: [] });
		}
		case "pending":
			return patch(prev, { pending: event.pending });
		case "state":
			return patch(prev, {
				connection: "online",
				agent: event.agent,
				agents: event.agents,
				harness: event.harness,
				models: event.models,
				model: event.model,
				thinking: event.thinking,
				thinkingLevels: event.thinkingLevels,
				useLibrary: event.useLibrary ?? true,
				busy: event.busy,
				pending: null,
				error: null,
			});
		case "run_start":
			return patch(prev, { busy: true });
		case "run_end":
			return patch(prev, { busy: false });
		case "error":
			return patch(prev, { error: event.message, pending: null });
		case "external_session": {
			const agent = { session: event.session, client: event.client };
			const known = prev.outsideAgents.some((a) => a.session === event.session);
			if (event.state === "disconnected")
				return patch(prev, { outsideAgents: prev.outsideAgents.filter((a) => a.session !== event.session) });
			// A session that connects again keeps its place.
			return patch(prev, {
				outsideAgents: known ? prev.outsideAgents.map((a) => (a.session === event.session ? agent : a)) : [...prev.outsideAgents, agent],
			});
		}
		default:
			return prev;
	}
}

export interface AgentStore extends Store<AgentSnapshot> {
	dispatch(event: AgentEvent): void;
}

export function createAgentStore(): AgentStore {
	const store = createStore<AgentSnapshot>(INITIAL_AGENT_SNAPSHOT);
	return {
		getSnapshot: store.getSnapshot,
		subscribe: store.subscribe,
		dispatch(event) {
			store.set(reduceAgent(store.getSnapshot(), event));
		},
	};
}

/** The single agent store of this page. */
export const agentStore = createAgentStore();

/** Just enough of any version's `state` message to read its protocol version. */
const StateHeader = z.object({ type: z.literal("state"), protocol: z.unknown().optional() });

/**
 * Detects a server speaking another protocol version before full validation (an older `state` message
 * needn't match this version's schema at all). Returns the server's version (0 when it has none), or null
 * when it isn't a mismatch.
 */
export function protocolMismatch(raw: unknown): number | null {
	const header = StateHeader.safeParse(raw);
	if (!header.success) return null;
	const { protocol } = header.data;
	if (typeof protocol !== "number") return 0;
	return protocol === PROTOCOL_VERSION ? null : protocol;
}

/**
 * The dev/testing override `?agentUrl=ws://localhost:<port>/ws` from a page query string.
 * Only plain ws:// URLs on localhost / 127.0.0.1 are accepted; anything else is ignored (null).
 */
export function agentUrlOverride(search: string): string | null {
	const value = new URLSearchParams(search).get("agentUrl");
	if (!value) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== "ws:") return null;
	if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
	if (url.username || url.password) return null;
	return url.href;
}
