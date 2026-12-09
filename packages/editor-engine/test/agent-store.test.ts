/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION, ServerMessage } from "@design-studio/protocol";
import { agentUrlOverride, createAgentStore, INITIAL_AGENT_SNAPSHOT, protocolMismatch, reduceAgent } from "../src/agent/agent-store";

const omp = { id: "omp", name: "omp", description: "Coding agent", available: true, detail: "omp 19.1.1" };
const claude = {
	id: "claude",
	name: "Claude Agent",
	description: "Anthropic's agent",
	available: false,
	detail: "Add your Anthropic API key",
	apiKey: { provider: "anthropic" as const, set: false, url: "https://console.anthropic.com/settings/keys" },
};

/** A v2 state message, validated like the panel does. */
function state(overrides: Record<string, unknown> = {}): ServerMessage {
	return ServerMessage.parse({
		type: "state",
		protocol: PROTOCOL_VERSION,
		agent: { id: "omp", name: "omp" },
		agents: [omp, claude],
		harness: "omp 19.1.1",
		models: [{ provider: "anthropic", id: "claude-sonnet", name: "Claude Sonnet", vision: true }],
		model: { provider: "anthropic", id: "claude-sonnet" },
		thinking: "medium",
		thinkingLevels: ["low", "medium", "high"],
		imageGen: false,
		busy: false,
		...overrides,
	});
}

describe("agent store", () => {
	test("starts connecting with no agent", () => {
		const store = createAgentStore();
		expect(store.getSnapshot()).toBe(INITIAL_AGENT_SNAPSHOT);
		expect(store.getSnapshot()).toMatchObject({ connection: "connecting", agent: null, pending: null, error: null, busy: false });
	});

	test("state → run_start → error → state", () => {
		const store = createAgentStore();
		const seen: unknown[] = [];
		store.subscribe(() => seen.push(store.getSnapshot()));

		store.dispatch(state());
		const online = store.getSnapshot();
		expect(online).toMatchObject({ connection: "online", agent: { id: "omp", name: "omp" }, harness: "omp 19.1.1", busy: false });
		expect(online.agents.map((a) => a.id)).toEqual(["omp", "claude"]);

		store.dispatch({ type: "run_start" });
		expect(store.getSnapshot().busy).toBe(true);

		store.dispatch({ type: "error", message: "The model is overloaded" });
		expect(store.getSnapshot()).toMatchObject({ busy: true, error: "The model is overloaded" });

		store.dispatch(state({ busy: false }));
		expect(store.getSnapshot()).toMatchObject({ busy: false, error: null, connection: "online" });
		expect(seen).toHaveLength(4);
	});

	test("tracks outside agents' sessions; a dropped connection forgets them", () => {
		const session = (id: string, client: string, s: "connected" | "disconnected"): ServerMessage => ({
			type: "external_session",
			project: { workspaceId: "ws", projectId: "site" },
			session: id,
			client,
			state: s,
		});
		let snap = reduceAgent(INITIAL_AGENT_SNAPSHOT, state());
		snap = reduceAgent(snap, session("a", "Claude Code", "connected"));
		snap = reduceAgent(snap, session("b", "Cursor", "connected"));
		const both = snap;
		// Connecting again (after going idle) changes nothing.
		expect(reduceAgent(both, session("a", "Claude Code", "connected"))).toBe(both);
		expect(both.outsideAgents).toEqual([
			{ session: "a", client: "Claude Code" },
			{ session: "b", client: "Cursor" },
		]);
		snap = reduceAgent(both, session("a", "Claude Code", "disconnected"));
		expect(snap.outsideAgents).toEqual([{ session: "b", client: "Cursor" }]);
		expect(reduceAgent(both, { type: "connection", connection: "connecting" }).outsideAgents).toEqual([]);
	});

	test("pending is set by a request and cleared by the next state or error", () => {
		let s = reduceAgent(INITIAL_AGENT_SNAPSHOT, state());
		s = reduceAgent(s, { type: "pending", pending: "agent" });
		expect(s.pending).toBe("agent");
		s = reduceAgent(s, state({ agent: { id: "claude", name: "Claude Agent" }, transcript: [] }));
		expect(s).toMatchObject({ pending: null, agent: { id: "claude", name: "Claude Agent" } });

		s = reduceAgent(s, { type: "pending", pending: "api_key" });
		s = reduceAgent(s, { type: "error", message: "That agent isn't available" });
		expect(s).toMatchObject({ pending: null, error: "That agent isn't available" });
	});

	test("no agent running", () => {
		const s = reduceAgent(
			INITIAL_AGENT_SNAPSHOT,
			state({ agent: null, harness: "", models: [], model: null, thinkingLevels: [], thinking: "" }),
		);
		expect(s).toMatchObject({ connection: "online", agent: null, models: [], model: null });
	});

	test("snapshots are frozen and reused when nothing changed", () => {
		const store = createAgentStore();
		let calls = 0;
		store.subscribe(() => calls++);
		store.dispatch(state());
		const first = store.getSnapshot();
		expect(Object.isFrozen(first)).toBe(true);

		store.dispatch(state()); // a new message with equal content
		store.dispatch({ type: "run_end", cost: 0, tokens: 0 }); // already idle
		store.dispatch({ type: "text_delta", delta: "hi" }); // chat only
		expect(store.getSnapshot()).toBe(first);
		expect(calls).toBe(1);

		store.dispatch(state({ thinking: "high" }));
		const second = store.getSnapshot();
		expect(second).not.toBe(first);
		expect(first.thinking).toBe("medium");
		// Unchanged fields keep their references (cheap equality checks in the UI).
		expect(second.models).toBe(first.models);
		expect(second.agents).toBe(first.agents);
	});

	test("dropping the connection clears busy and pending", () => {
		let s = reduceAgent(INITIAL_AGENT_SNAPSHOT, state({ busy: true }));
		s = reduceAgent(s, { type: "pending", pending: "agent" });
		s = reduceAgent(s, { type: "connection", connection: "offline" });
		expect(s).toMatchObject({ connection: "offline", busy: false, pending: null });
		s = reduceAgent(s, { type: "connection", connection: "incompatible" });
		expect(s.connection).toBe("incompatible");
	});

	test("unsubscribe stops notifications", () => {
		const store = createAgentStore();
		let calls = 0;
		const off = store.subscribe(() => calls++);
		off();
		store.dispatch(state());
		expect(calls).toBe(0);
	});
});

describe("protocolMismatch", () => {
	test("flags another version's state before schema validation", () => {
		expect(protocolMismatch({ type: "state", protocol: 1, harness: "omp", models: [] })).toBe(1);
		expect(protocolMismatch({ type: "state" })).toBe(0);
		expect(protocolMismatch({ type: "state", protocol: PROTOCOL_VERSION })).toBeNull();
		expect(protocolMismatch({ type: "text_delta", delta: "x" })).toBeNull();
		expect(protocolMismatch(null)).toBeNull();
		expect(protocolMismatch("state")).toBeNull();
	});
});

describe("agentUrlOverride", () => {
	test("accepts ws:// on localhost and 127.0.0.1", () => {
		expect(agentUrlOverride("?agentUrl=ws://localhost:4398/ws")).toBe("ws://localhost:4398/ws");
		expect(agentUrlOverride("?agentUrl=ws%3A%2F%2F127.0.0.1%3A4399%2Fws")).toBe("ws://127.0.0.1:4399/ws");
		expect(agentUrlOverride("?x=1&agentUrl=ws://localhost/ws")).toBe("ws://localhost/ws");
	});

	test("rejects everything else", () => {
		for (const search of [
			"",
			"?agentUrl=",
			"?agentUrl=not a url",
			"?agentUrl=wss://localhost:4398/ws",
			"?agentUrl=http://localhost:4398/ws",
			"?agentUrl=ws://example.com:4398/ws",
			"?agentUrl=ws://localhost.example.com/ws",
			"?agentUrl=ws://user:pw@localhost:4398/ws",
			"?agentUrl=ws://192.168.1.10:4398/ws",
		]) {
			expect(agentUrlOverride(search)).toBeNull();
		}
	});
});
