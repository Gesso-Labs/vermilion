import { describe, expect, test } from "bun:test";
import type {
	AgentEvent,
	AgentProvider,
	AgentSession,
	AgentSessionState,
	ProviderContext,
	ProviderStatus,
	SessionOptions,
} from "@design-studio/agent-core";
import { libraryContext } from "@design-studio/design-tools";
import type { OpenProject } from "@design-studio/design-tools/server";
import {
	type ClientMessage,
	PROTOCOL_VERSION,
	type ProjectEvent,
	type ServerMessage,
	StateMessage,
	type TranscriptItem,
} from "@design-studio/protocol";
import type { Project } from "@design-studio/workspace";
import { createHub, NO_AGENT, type ProjectRef } from "../src/lib/hub.ts";
import type { UserConfig, UserConfigStore } from "../src/lib/user-config.ts";

class FakeSession implements AgentSession {
	aborted = 0;
	disposed = false;
	busy = false;
	prompts: string[] = [];
	private listeners = new Set<(event: AgentEvent) => void>();

	constructor(
		readonly providerId: string,
		readonly options: SessionOptions,
	) {}

	state(): AgentSessionState {
		return {
			harness: `${this.providerId} 1.0`,
			models: [{ provider: "test", id: "m1", name: "Model 1", vision: true }],
			model: { provider: "test", id: "m1" },
			thinking: "medium",
			thinkingLevels: ["low", "medium", "high"],
			imageGen: false,
			tools: ["design_read"],
			busy: this.busy,
		};
	}
	/** What transcript() returns; a greeting by default. */
	transcriptItems: TranscriptItem[] | null = null;
	transcript(): TranscriptItem[] {
		return this.transcriptItems ?? [{ kind: "user", text: `hello ${this.providerId}` }];
	}
	subscribe(listener: (event: AgentEvent) => void) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
	emit(event: AgentEvent) {
		for (const l of this.listeners) l(event);
	}
	async prompt(input: { text: string }) {
		this.prompts.push(input.text);
	}
	async abort() {
		this.aborted++;
	}
	newChats = 0;
	async newChat() {
		this.newChats++;
	}
	async setModel() {}
	async setThinking() {}
	async dispose() {
		this.disposed = true;
	}
}

interface FakeProvider extends AgentProvider {
	sessions: FakeSession[];
	contexts: ProviderContext[];
	/** Set to make createSession fail. */
	failCreate?: string;
	/** Set to hold createSession until it resolves. */
	gate?: Promise<void>;
	/** Records when createSession calls start and end, shared between providers to see overlaps. */
	trace?: string[];
}

function fakeProvider(id: string, status: (ctx: ProviderContext) => ProviderStatus): FakeProvider {
	const provider: FakeProvider = {
		id,
		name: `Agent ${id}`,
		description: `The ${id} agent.`,
		sessions: [],
		contexts: [],
		async detect(ctx) {
			provider.contexts.push(ctx);
			return status(ctx);
		},
		async createSession(options) {
			provider.trace?.push(`start ${id}`);
			try {
				await provider.gate;
				if (provider.failCreate) throw new Error(provider.failCreate);
				const session = new FakeSession(id, options);
				provider.sessions.push(session);
				return session;
			} finally {
				provider.trace?.push(`end ${id}`);
			}
		},
	};
	return provider;
}

const available = (detail = "1.0"): ProviderStatus => ({ available: true, detail });
const unavailable = (detail = "Not installed"): ProviderStatus => ({ available: false, detail });

/** Like the Claude adapter: needs an Anthropic key; "sk-bad" is rejected. */
function keyProvider(id: string, env?: string): FakeProvider {
	return fakeProvider(id, (ctx) => {
		const key = env ?? ctx.apiKeys.anthropic;
		const apiKey = {
			provider: "anthropic" as const,
			set: !!key,
			url: "https://keys.example",
			source: env ? ("env" as const) : key ? ("saved" as const) : null,
		};
		if (!key) return { available: false, detail: "Add a key", apiKey };
		if (key === "sk-bad") return { available: false, detail: "That API key was rejected.", apiKey };
		return { available: true, detail: "2.0", apiKey };
	});
}

interface MemoryStore extends UserConfigStore {
	saved: UserConfig;
	writes: UserConfig[];
	failWrites: boolean;
}

function memoryStore(initial: UserConfig = {}): MemoryStore {
	const store: MemoryStore = {
		file: "/memory/agent-server.json",
		saved: initial,
		writes: [],
		failWrites: false,
		async read() {
			return store.saved;
		},
		async write(config) {
			if (store.failWrites) throw new Error("disk full");
			store.writes.push(config);
			store.saved = config;
		},
	};
	return store;
}

/** A project watch the test drives: `emit` stands for a change on disk or in the dev server. */
interface FakeWatch {
	dir: string;
	emit(event: ProjectEvent["event"]): void;
	closed: boolean;
}

const RUNNING: ProjectEvent["event"] = { kind: "dev", state: "running", url: "http://127.0.0.1:4500", error: null };
const COMPILED: ProjectEvent["event"] = { kind: "compile", state: "ok", message: null, file: null, line: null };

async function setup(providers: FakeProvider[], options: { saved?: UserConfig; preferred?: string } = {}) {
	const store = memoryStore(options.saved);
	const sent: ServerMessage[] = [];
	/** Messages sent to one tab, by tab. */
	const direct = new Map<string, ServerMessage[]>();
	const logs: string[] = [];
	const opened: OpenProject[] = [];
	const watches: FakeWatch[] = [];
	/** Images saved per project folder by `saveAttachments`; the project "broken" fails to save. */
	const attachments: { dir: string; count: number }[] = [];
	/** Tabs told that they opened a project (for outside agents' presence). */
	const tabOpened: string[] = [];
	let runsEnded = 0;
	const hub = createHub<string>({
		providers,
		store,
		preferredAgent: options.preferred,
		// Each project's session keeps its chat in the project's folder; the tests find sessions by it.
		sessionOptions: (_provider, project) => ({
			tools: [],
			execute: async () => ({ text: "" }),
			systemPrompt: "Design.",
			workDir: "/work",
			...(project ? { chatDir: project.dir } : {}),
		}),
		broadcast: (msg) => sent.push(msg),
		send: (client, msg) => direct.set(client, [...(direct.get(client) ?? []), msg]),
		settleToolCall: () => {},
		resolveProject: async (ref) => {
			if (ref.projectId === "gone") throw new Error("Project not found.");
			// Looking a project up is asynchronous, so a tab can move on meanwhile.
			await Promise.resolve();
			return { project: projectManifest(ref), dir: `/ws/${ref.workspaceId}/${ref.projectId}` };
		},
		projectOpened: (open) => opened.push(open),
		tabOpenedProject: (client, ref) => tabOpened.push(`${client} ${ref.projectId}`),
		watchProject: (open, emit) => {
			const watch: FakeWatch = { dir: open.dir, emit, closed: false };
			watches.push(watch);
			return {
				current: () => [RUNNING, COMPILED],
				close: () => {
					watch.closed = true;
				},
			};
		},
		runEnded: () => runsEnded++,
		saveAttachments: async (open, images) => {
			if (open.project.id === "broken") throw new Error("disk full");
			attachments.push({ dir: open.dir, count: images.length });
			return images.map((_, i) => `.vermilion/attachments/${i + 1}.png`);
		},
		log: (line) => logs.push(line),
	});
	await hub.start();
	const states = () => sent.filter((m) => m.type === "state").map((m) => StateMessage.parse(m));
	const lastState = () => {
		const all = states();
		const last = all[all.length - 1];
		if (!last) throw new Error("No state was broadcast");
		return last;
	};
	/** The project events one tab received, in order. */
	const eventsOf = (client: string) =>
		(direct.get(client) ?? []).flatMap((m) => (m.type === "project_event" ? [{ project: m.project.projectId, event: m.event }] : []));
	return {
		hub,
		store,
		sent,
		logs,
		/** Every message sent to one tab. */
		messagesTo: (client: string) => direct.get(client) ?? [],
		opened,
		watches,
		attachments,
		tabOpened,
		eventsOf,
		runsEnded: () => runsEnded,
		states,
		lastState,
	};
}

function projectManifest(ref: ProjectRef): Project {
	return {
		id: ref.projectId,
		workspaceId: ref.workspaceId,
		name: ref.projectId,
		type: ref.type,
		size: null,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		openedAt: null,
		thumbnailVersion: 0,
	};
}

describe("startup", () => {
	test("starts the saved agent first", async () => {
		const [a, b, c] = [fakeProvider("a", () => available()), fakeProvider("b", () => available()), fakeProvider("c", () => available())];
		const { hub } = await setup([a, b, c], { saved: { agent: "c" }, preferred: "b" });
		expect(hub.running()?.provider.id).toBe("c");
		expect(a.sessions.length + b.sessions.length).toBe(0);
	});

	test("then the --agent choice, when the saved one can't run", async () => {
		const [a, b, c] = [fakeProvider("a", () => available()), fakeProvider("b", () => available()), fakeProvider("c", () => unavailable())];
		const { hub } = await setup([a, b, c], { saved: { agent: "c" }, preferred: "b" });
		expect(hub.running()?.provider.id).toBe("b");
	});

	test("then the first available agent", async () => {
		const [a, b] = [fakeProvider("a", () => unavailable()), fakeProvider("b", () => available())];
		const { hub, logs } = await setup([a, b], { saved: { agent: "gone" }, preferred: "nope" });
		expect(hub.running()?.provider.id).toBe("b");
		expect(logs.join("\n")).toContain('Unknown agent "gone"');
	});

	test("moves on when an available agent fails to start", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => available())];
		a.failCreate = "boom";
		const { hub, lastState, sent } = await setup([a, b]);
		expect(hub.running()?.provider.id).toBe("b");
		sent.push(hub.state());
		expect(lastState().agents[0]).toMatchObject({ id: "a", available: false, detail: "boom" });
	});

	test("runs without an agent when none is available, and reports every status", async () => {
		const [a, b] = [fakeProvider("a", () => unavailable("Install a")), keyProvider("b")];
		const { hub, logs } = await setup([a, b]);
		expect(hub.running()).toBeNull();
		expect(logs.join("\n")).toContain("Install a");
		const state = StateMessage.parse(hub.state());
		expect(state).toEqual({
			type: "state",
			protocol: PROTOCOL_VERSION,
			agent: null,
			agents: [
				{ id: "a", name: "Agent a", description: "The a agent.", available: false, detail: "Install a" },
				{
					id: "b",
					name: "Agent b",
					description: "The b agent.",
					available: false,
					detail: "Add a key",
					apiKey: { provider: "anthropic", set: false, url: "https://keys.example" },
				},
			],
			harness: "",
			models: [],
			model: null,
			thinking: "",
			thinkingLevels: [],
			imageGen: false,
			useLibrary: true,
			busy: false,
		});
	});

	test("hands the saved key to detect and createSession", async () => {
		const b = keyProvider("b");
		const { hub } = await setup([b], { saved: { apiKeys: { anthropic: "sk-good" } } });
		expect(b.contexts).toEqual([{ apiKeys: { anthropic: "sk-good" } }]);
		expect(b.sessions[0]?.options.context).toEqual({ apiKeys: { anthropic: "sk-good" } });
		expect(hub.running()?.detail).toBe("2.0");
	});
});

describe("set_agent", () => {
	test("replaces the session, saves the choice and redraws the chat from the new session", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => available("b 3.1"))];
		const { hub, store, lastState, messagesTo } = await setup([a, b]);
		const old = a.sessions[0];
		await hub.handleMessage({ type: "set_project", project: null }, "tab");
		await hub.handleMessage({ type: "set_agent", id: "b" }, "tab");
		expect(old?.aborted).toBeGreaterThan(0);
		expect(old?.disposed).toBe(true);
		expect(hub.running()?.provider.id).toBe("b");
		expect(store.saved).toEqual({ agent: "b" });
		const state = lastState();
		expect(state.agent).toEqual({ id: "b", name: "Agent b" });
		expect(state.harness).toBe("b 1.0");
		// Each tab redraws its chat from the new agent's session.
		expect(messagesTo("tab").findLast((m) => m.type === "state")).toMatchObject({ transcript: [{ kind: "user", text: "hello b" }] });
	});

	test("keeps the running session when it's chosen again, and remembers the choice", async () => {
		const a = fakeProvider("a", () => available());
		const { hub, store, lastState } = await setup([a]);
		await hub.handleMessage({ type: "set_agent", id: "a" }, "tab");
		expect(a.sessions).toHaveLength(1);
		expect(a.sessions[0]?.disposed).toBe(false);
		expect(store.saved).toEqual({ agent: "a" });
		expect(lastState().agent?.id).toBe("a");
	});

	test("ignores events from the replaced session and forwards the new one's", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => available())];
		const { hub, messagesTo } = await setup([a, b]);
		const old = a.sessions[0];
		await hub.handleMessage({ type: "set_project", project: null }, "tab");
		await hub.handleMessage({ type: "set_agent", id: "b" }, "tab");
		const before = messagesTo("tab").length;
		old?.emit({ type: "text_delta", delta: "late" });
		b.sessions[0]?.emit({ type: "text_delta", delta: "fresh" });
		b.sessions[0]?.emit({ type: "state_changed" });
		const after = messagesTo("tab").slice(before);
		expect(after.map((m) => m.type)).toEqual(["text_delta", "state"]);
		expect(after[0]).toEqual({ type: "text_delta", delta: "fresh" });
	});

	test("rejects unknown and unavailable agents and changes nothing", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => unavailable("Run omp and /login"))];
		const { hub, store } = await setup([a, b]);
		await expect(hub.handleMessage({ type: "set_agent", id: "zzz" }, "tab")).rejects.toThrow('Unknown agent "zzz"');
		await expect(hub.handleMessage({ type: "set_agent", id: "b" }, "tab")).rejects.toThrow("Agent b isn't available: Run omp and /login");
		expect(hub.running()?.session).toBe(a.sessions[0] as AgentSession);
		expect(a.sessions[0]?.disposed).toBe(false);
		expect(store.writes).toEqual([]);
	});

	test("keeps the current session when the new one fails to start", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => available())];
		b.failCreate = "no models";
		const { hub, store } = await setup([a, b]);
		await expect(hub.handleMessage({ type: "set_agent", id: "b" }, "tab")).rejects.toThrow("no models");
		expect(hub.running()?.provider.id).toBe("a");
		expect(a.sessions[0]?.disposed).toBe(false);
		expect(store.writes).toEqual([]);
	});

	test("starts an agent when none was running", async () => {
		let ready = false;
		const a = fakeProvider("a", () => (ready ? available() : unavailable()));
		const { hub, lastState } = await setup([a]);
		expect(hub.running()).toBeNull();
		ready = true;
		await hub.handleMessage({ type: "set_agent", id: "a" }, "tab");
		expect(lastState().agent?.id).toBe("a");
	});

	test("still switches when the choice can't be saved, and says so", async () => {
		const [a, b] = [fakeProvider("a", () => available()), fakeProvider("b", () => available())];
		const { hub, store, sent } = await setup([a, b]);
		store.failWrites = true;
		await hub.handleMessage({ type: "set_agent", id: "b" }, "tab");
		expect(hub.running()?.provider.id).toBe("b");
		expect(sent.some((m) => m.type === "notice" && m.text.includes("disk full"))).toBe(true);
	});

	test("runs switches one at a time", async () => {
		const [a, b, c] = [fakeProvider("a", () => available()), fakeProvider("b", () => available()), fakeProvider("c", () => available())];
		const { hub, store } = await setup([a, b, c]);
		const gate = Promise.withResolvers<void>();
		const trace: string[] = [];
		for (const p of [b, c]) {
			p.gate = gate.promise;
			p.trace = trace;
		}
		const toB = hub.handleMessage({ type: "set_agent", id: "b" }, "tab");
		const toC = hub.handleMessage({ type: "set_agent", id: "c" }, "tab");
		gate.resolve();
		await Promise.all([toB, toC]);
		expect(trace).toEqual(["start b", "end b", "start c", "end c"]);
		expect(hub.running()?.provider.id).toBe("c");
		expect(b.sessions[0]?.disposed).toBe(true);
		expect(a.sessions[0]?.disposed).toBe(true);
		expect(store.saved.agent).toBe("c");
	});
});

describe("set_api_key", () => {
	test("saves the key, re-checks every agent and starts one when none was running", async () => {
		const [a, b] = [fakeProvider("a", () => unavailable()), keyProvider("b")];
		const { hub, store, lastState, sent } = await setup([a, b]);
		expect(hub.running()).toBeNull();
		await hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-good" }, "tab");
		expect(store.saved).toEqual({ apiKeys: { anthropic: "sk-good" } });
		expect(a.contexts.at(-1)).toEqual({ apiKeys: { anthropic: "sk-good" } });
		expect(b.contexts.at(-1)).toEqual({ apiKeys: { anthropic: "sk-good" } });
		const state = lastState();
		expect(state.agent?.id).toBe("b");
		expect(state.agents[1]?.apiKey).toEqual({ provider: "anthropic", set: true, url: "https://keys.example" });
		// The key never goes back to the studio.
		expect(JSON.stringify(sent)).not.toContain("sk-good");
	});

	test("reports a rejected key without starting the agent", async () => {
		const b = keyProvider("b");
		const { hub, lastState } = await setup([b]);
		await hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-bad" }, "tab");
		expect(hub.running()).toBeNull();
		expect(lastState().agents[0]).toMatchObject({ available: false, detail: "That API key was rejected.", apiKey: { set: true } });
	});

	test("restarts the running agent that uses the key", async () => {
		const b = keyProvider("b");
		const { hub, lastState } = await setup([b], { saved: { agent: "b", apiKeys: { anthropic: "sk-one" } } });
		const old = b.sessions[0];
		await hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-two" }, "tab");
		expect(old?.disposed).toBe(true);
		expect(b.sessions).toHaveLength(2);
		expect(b.sessions[1]?.options.context).toEqual({ apiKeys: { anthropic: "sk-two" } });
		expect(hub.running()?.session).toBe(b.sessions[1] as AgentSession);
		expect(lastState().agent?.id).toBe("b");
	});

	test("doesn't restart for the same key, another agent or a key from the environment", async () => {
		const [a, b] = [fakeProvider("a", () => available()), keyProvider("b")];
		const first = await setup([a, b], { saved: { apiKeys: { anthropic: "sk-one" } } });
		await first.hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-two" }, "tab");
		expect(a.sessions).toHaveLength(1);
		expect(a.sessions[0]?.disposed).toBe(false);

		const envKey = keyProvider("e", "sk-env");
		const second = await setup([envKey], { saved: { apiKeys: { anthropic: "sk-one" } } });
		await second.hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-two" }, "tab");
		expect(envKey.sessions).toHaveLength(1);

		const same = keyProvider("s");
		const third = await setup([same], { saved: { apiKeys: { anthropic: "sk-one" } } });
		await third.hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-one" }, "tab");
		expect(same.sessions).toHaveLength(1);
	});

	test("removing the key stops that agent and falls back to another available one", async () => {
		const [a, b] = [fakeProvider("a", () => available()), keyProvider("b")];
		const { hub, store, lastState } = await setup([a, b], { saved: { agent: "b", apiKeys: { anthropic: "sk-one" } } });
		expect(hub.running()?.provider.id).toBe("b");
		await hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: null }, "tab");
		expect(store.saved).toEqual({ agent: "b" });
		expect(b.sessions[0]?.disposed).toBe(true);
		expect(lastState().agent?.id).toBe("a");
	});

	test("changes nothing when the key can't be saved", async () => {
		const b = keyProvider("b");
		const { hub, store } = await setup([b]);
		store.failWrites = true;
		const checks = b.contexts.length;
		await expect(hub.handleMessage({ type: "set_api_key", provider: "anthropic", key: "sk-good" }, "tab")).rejects.toThrow("disk full");
		expect(b.contexts).toHaveLength(checks);
		expect(hub.running()).toBeNull();
	});
});

describe("refresh_agents", () => {
	test("re-checks every agent and starts one once it can run", async () => {
		let installed = false;
		const a = fakeProvider("a", () => (installed ? available("a 2.0") : unavailable()));
		const { hub, lastState } = await setup([a]);
		await hub.handleMessage({ type: "refresh_agents" }, "tab");
		expect(lastState()).toMatchObject({ agent: null, agents: [{ available: false }] });
		installed = true;
		await hub.handleMessage({ type: "refresh_agents" }, "tab");
		expect(lastState()).toMatchObject({ agent: { id: "a" }, agents: [{ available: true, detail: "a 2.0" }] });
	});
});

describe("without an agent", () => {
	test("asks the user to choose one for prompts, new chats, models and thinking", async () => {
		const { hub } = await setup([fakeProvider("a", () => unavailable())]);
		const messages: ClientMessage[] = [
			{ type: "prompt", text: "Hi", images: [] },
			{ type: "new_chat" },
			{ type: "set_model", provider: "x", id: "y" },
			{ type: "set_thinking", level: "high" },
		];
		for (const msg of messages) {
			await expect(hub.handleMessage(msg, "tab")).rejects.toThrow(NO_AGENT);
		}
		await hub.handleMessage({ type: "abort" }, "tab");
	});

	test("forwards prompts with the studio context once an agent runs", async () => {
		const a = fakeProvider("a", () => available());
		const { hub } = await setup([a]);
		await hub.handleMessage({ type: "prompt", text: "Hi", images: [], context: "Artboard 1" }, "tab-2");
		expect(a.sessions[0]?.prompts[0]).toContain("<studio_context>\nArtboard 1\n</studio_context>");
	});
});

/** The session of a project's conversation (its chat folder is the project's folder in these tests). */
const sessionIn = (provider: FakeProvider, dir: string | undefined) => {
	const session = provider.sessions.find((s) => s.options.chatDir === dir && !s.disposed);
	if (!session) throw new Error(`No session for ${dir ?? "tabs without a project"}`);
	return session;
};

describe("one conversation per project", () => {
	const site: ProjectRef = { workspaceId: "ws", projectId: "site", type: "website" };
	const poster: ProjectRef = { workspaceId: "ws", projectId: "poster", type: "canvas" };
	const setProject = (project: ProjectRef | null): ClientMessage => ({ type: "set_project", project });
	const prompt: ClientMessage = { type: "prompt", text: "Hi", images: [] };
	const typesTo = (messages: ServerMessage[]) => messages.map((m) => m.type);

	async function twoProjects() {
		const a = fakeProvider("a", () => available());
		const env = await setup([a]);
		await env.hub.handleMessage(setProject(site), "site-1");
		await env.hub.handleMessage(setProject(poster), "poster-1");
		await env.hub.handleMessage(setProject(site), "site-2");
		return { a, ...env, siteSession: sessionIn(a, "/ws/ws/site"), posterSession: sessionIn(a, "/ws/ws/poster") };
	}

	test("each project gets its own session, kept in its folder, and each tab its project's chat", async () => {
		const { a, hub, messagesTo, siteSession, posterSession } = await twoProjects();
		// The session for tabs without a project, then one per project; two tabs on one project share it.
		expect(a.sessions.map((s) => s.options.chatDir)).toEqual([undefined, "/ws/ws/site", "/ws/ws/poster"]);
		const state = messagesTo("site-1").findLast((m) => m.type === "state");
		expect(state).toMatchObject({ project: { workspaceId: "ws", projectId: "site" }, transcript: [{ kind: "user", text: "hello a" }] });

		await hub.handleMessage(prompt, "poster-1");
		expect(posterSession.prompts[0]).toContain("Open project: a canvas project.");
		expect(siteSession.prompts).toEqual([]);
		// A project's design tools run in a tab that has it open.
		expect(hub.tabFor({ workspaceId: "ws", projectId: "poster" })).toBe("poster-1");
		expect(hub.tabFor({ workspaceId: "ws", projectId: "site" })).toBe("site-2");
	});

	test("a run's events reach only its project's tabs; the others learn where the agent works", async () => {
		const { hub, messagesTo, siteSession, posterSession } = await twoProjects();
		const before = messagesTo("poster-1").length;
		siteSession.busy = true;
		siteSession.emit({ type: "run_start" });
		siteSession.emit({ type: "tool_start", id: "t1", name: "code_write_file", args: { path: "app/page.tsx" } });
		for (const tab of ["site-1", "site-2"]) expect(typesTo(messagesTo(tab))).toContain("tool_start");
		const posterMessages = messagesTo("poster-1").slice(before);
		expect(typesTo(posterMessages)).toEqual(["state"]);
		expect(posterMessages[0]).toMatchObject({ busy: false, elsewhere: [{ workspaceId: "ws", projectId: "site", name: "site" }] });
		expect(hub.busyProjects()).toEqual([{ workspaceId: "ws", projectId: "site" }]);
		expect(hub.agentBusyOn({ workspaceId: "ws", projectId: "poster" })).toBe(false);

		// Runs in two projects go on side by side.
		posterSession.busy = true;
		posterSession.emit({ type: "run_start" });
		expect(hub.busyProjects()).toHaveLength(2);
	});

	test("a prompt shows in the project's other tabs at once, not in other projects", async () => {
		const { hub, messagesTo } = await twoProjects();
		const images = [{ data: "iVBORw0KGgo=", mimeType: "image/png" }];
		await hub.handleMessage({ ...prompt, text: "Make it warmer", images, context: "Route: /" }, "site-1");
		expect(messagesTo("site-2").findLast((m) => m.type === "user_message")).toEqual({
			type: "user_message",
			text: "Make it warmer",
			images,
		});
		expect(typesTo(messagesTo("site-1"))).not.toContain("user_message");
		expect(typesTo(messagesTo("poster-1"))).not.toContain("user_message");
	});

	test("new_chat starts over in the tab's project only", async () => {
		const { hub, messagesTo, siteSession, posterSession } = await twoProjects();
		const posterBefore = messagesTo("poster-1").length;
		await hub.handleMessage({ type: "new_chat" }, "site-2");
		expect([siteSession.newChats, posterSession.newChats]).toEqual([1, 0]);
		for (const tab of ["site-1", "site-2"]) expect(messagesTo(tab).at(-1)).toMatchObject({ type: "state", transcript: expect.any(Array) });
		expect(messagesTo("poster-1")).toHaveLength(posterBefore);
	});

	test("a tab that opens mid-run gets the run: its start, the streaming item and the calls being written", async () => {
		let now = 1000;
		const spy = Date.now;
		Date.now = () => now;
		try {
			const { hub, messagesTo, siteSession } = await twoProjects();
			siteSession.busy = true;
			siteSession.emit({ type: "run_start" });
			now = 4000;
			siteSession.emit({ type: "tool_start", id: "t1", name: "code_read_file", args: { path: "app/page.tsx" } });
			now = 5000;
			siteSession.emit({ type: "tool_end", id: "t1", name: "code_read_file", isError: false, text: "", images: [] });
			now = 6000;
			siteSession.emit({ type: "thinking_delta", delta: "The hero needs" });
			now = 7000;
			siteSession.emit({ type: "tool_draft", id: "t2", name: "code_write_file", args: { path: "components/Hero.tsx" }, lines: 12 });
			siteSession.transcriptItems = [{ kind: "tool", id: "t1", name: "code_read_file", status: "done" }];
			await hub.handleMessage(setProject(site), "late");
			const state = StateMessage.parse(messagesTo("late").findLast((m) => m.type === "state"));
			expect(state.run).toEqual({
				startedAt: 1000,
				quietSince: 5000,
				live: null,
				drafts: [{ id: "t2", name: "code_write_file", args: { path: "components/Hero.tsx" }, lines: 12, startedAt: 7000 }],
			});
			expect(state.transcript).toEqual([
				{ kind: "tool", id: "t1", name: "code_read_file", status: "done", startedAt: 4000, endedAt: 5000 },
			]);
		} finally {
			Date.now = spy;
		}
	});

	test("a project's conversation closes when its last tab leaves, but not during a run", async () => {
		const { hub, siteSession, posterSession } = await twoProjects();
		const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
		hub.clientClosed("poster-1");
		await settled();
		expect(posterSession.disposed).toBe(true);
		siteSession.busy = true;
		siteSession.emit({ type: "run_start" });
		hub.clientClosed("site-1");
		hub.clientClosed("site-2");
		expect(siteSession.disposed).toBe(false);
		siteSession.busy = false;
		siteSession.emit({ type: "run_end", cost: 0, tokens: 0 });
		await settled();
		expect(siteSession.disposed).toBe(true);
	});
});

describe("set_project", () => {
	const site: ProjectRef = { workspaceId: "ws", projectId: "site", type: "website" };
	const poster: ProjectRef = { workspaceId: "ws", projectId: "poster", type: "canvas" };
	const setProject = (project: ProjectRef | null): ClientMessage => ({ type: "set_project", project });
	const prompt: ClientMessage = { type: "prompt", text: "Hi", images: [] };
	/** Every prompt any session got, in order. */
	const promptsOf = (provider: FakeProvider) => provider.sessions.flatMap((s) => s.prompts);

	test("adds the project type before the studio's own context", async () => {
		const a = fakeProvider("a", () => available());
		const { hub } = await setup([a]);
		await hub.handleMessage(setProject(site), "tab");
		await hub.handleMessage({ ...prompt, context: "Route: /pricing" }, "tab");
		expect(promptsOf(a)[0]).toContain(
			`<studio_context>\nOpen project: a website project.\n${libraryContext(true)}\nRoute: /pricing\n</studio_context>`,
		);
	});

	test("tells the agent on every code-project prompt whether to use the library on its own, as saved", async () => {
		const a = fakeProvider("a", () => available());
		const { hub, store, lastState } = await setup([a]);
		await hub.handleMessage(setProject(site), "tab");
		expect(hub.useLibrary()).toBe(true);
		await hub.handleMessage({ type: "set_use_library", on: false }, "tab");
		expect(store.saved.useLibrary).toBe(false);
		expect(lastState().useLibrary).toBe(false);
		await hub.handleMessage(prompt, "tab");
		await hub.handleMessage({ type: "set_use_library", on: true }, "tab");
		await hub.handleMessage(prompt, "tab");
		const prompts = () => a.sessions.flatMap((s) => s.prompts);
		const [off, on] = prompts();
		expect(off).toContain(libraryContext(false));
		expect(on).toContain(libraryContext(true));
		expect(libraryContext(false)).not.toBe(libraryContext(true));
		// Canvas projects have no library.
		await hub.handleMessage(setProject(poster), "tab");
		await hub.handleMessage(prompt, "tab");
		expect(prompts()[2]).not.toContain("Skill library");
	});

	test("starts with the saved library setting", async () => {
		const { hub } = await setup([fakeProvider("a", () => available())], { saved: { useLibrary: false } });
		expect(hub.useLibrary()).toBe(false);
		expect(hub.state().useLibrary).toBe(false);
	});

	test("saves the images of a prompt into an open code project and names them in the context", async () => {
		const a = fakeProvider("a", () => available());
		const { hub, attachments, logs } = await setup([a]);
		const images = [
			{ data: "iVBORw0KGgo=", mimeType: "image/png" },
			{ data: "iVBORw0KGgo=", mimeType: "image/png" },
		];
		await hub.handleMessage(setProject(site), "tab");
		await hub.handleMessage({ ...prompt, images, context: "Route: /" }, "tab");
		expect(attachments).toEqual([{ dir: "/ws/ws/site", count: 2 }]);
		expect(promptsOf(a)[0]).toContain(
			`Open project: a website project.\n${libraryContext(true)}\nAttached images saved in the project: .vermilion/attachments/1.png, .vermilion/attachments/2.png (place them with code_add_media).\nRoute: /`,
		);

		// Canvas projects keep images in the prompt only; a failed save still sends the prompt.
		await hub.handleMessage(setProject(poster), "tab");
		await hub.handleMessage({ ...prompt, images }, "tab");
		await hub.handleMessage(setProject({ workspaceId: "ws", projectId: "broken", type: "app" }), "tab");
		await hub.handleMessage({ ...prompt, images }, "tab");
		expect(attachments).toHaveLength(1);
		expect(
			promptsOf(a)
				.slice(1)
				.some((p) => p.includes("Attached images")),
		).toBe(false);
		expect(promptsOf(a)).toHaveLength(3);
		expect(logs).toContain("Couldn't save the attached images: disk full");
	});

	test("a project's design tools move to its most recently active tab when one closes", async () => {
		const { hub } = await setup([fakeProvider("a", () => available())]);
		await hub.handleMessage(setProject(site), "tab-1");
		await hub.handleMessage(setProject(site), "tab-3");
		await hub.handleMessage(prompt, "tab-1");
		const ids = { workspaceId: "ws", projectId: "site" };
		expect(hub.tabFor(ids)).toBe("tab-1");
		hub.clientClosed("tab-1");
		expect(hub.tabFor(ids)).toBe("tab-3");
		hub.clientClosed("tab-3");
		expect(hub.tabFor(ids)).toBeNull();
	});

	test("a project that can't be found is reported to the tab", async () => {
		const { hub, opened } = await setup([fakeProvider("a", () => available())]);
		await expect(hub.handleMessage(setProject({ ...site, projectId: "gone" }), "tab")).rejects.toThrow("Project not found.");
		expect(opened).toEqual([]);
	});

	test("reports the end of every agent run", async () => {
		const a = fakeProvider("a", () => available());
		const { runsEnded } = await setup([a]);
		a.sessions[0]?.emit({ type: "run_start" });
		a.sessions[0]?.emit({ type: "run_end", cost: 0, tokens: 10 });
		expect(runsEnded()).toBe(1);
	});
});

describe("tabs for outside agents", () => {
	const poster: ProjectRef = { workspaceId: "ws", projectId: "poster", type: "canvas" };
	const site: ProjectRef = { workspaceId: "ws", projectId: "site", type: "website" };
	const setProject = (project: ProjectRef | null): ClientMessage => ({ type: "set_project", project });
	const ids = { workspaceId: "ws", projectId: "poster" };

	test("lists the tabs with a project open, the most recently active first", async () => {
		const { hub, tabOpened } = await setup([fakeProvider("a", () => available())]);
		await hub.handleMessage(setProject(poster), "tab-1");
		await hub.handleMessage(setProject(poster), "tab-2");
		await hub.handleMessage(setProject(site), "tab-3");
		expect(tabOpened).toEqual(["tab-1 poster", "tab-2 poster", "tab-3 site"]);
		expect(hub.tabsWith(ids)).toEqual(["tab-2", "tab-1"]);
		// Any message counts as activity, a tool result too.
		await hub.handleMessage({ type: "tool_result", id: "x", result: { text: "ok" } }, "tab-1");
		expect(hub.tabsWith(ids)).toEqual(["tab-1", "tab-2"]);
		hub.clientClosed("tab-1");
		expect(hub.tabsWith(ids)).toEqual(["tab-2"]);
		await hub.handleMessage(setProject(null), "tab-2");
		expect(hub.tabsWith(ids)).toEqual([]);
	});

	test("knows when the built-in agent is in a run on a project", async () => {
		const a = fakeProvider("a", () => available());
		const { hub } = await setup([a]);
		await hub.handleMessage(setProject(poster), "tab-1");
		await hub.handleMessage(setProject(site), "tab-2");
		await hub.handleMessage({ type: "prompt", text: "Hi", images: [] }, "tab-1");
		expect(hub.agentBusyOn(ids)).toBe(false);
		const session = sessionIn(a, "/ws/ws/poster");
		if (!session) throw new Error("no session");
		session.busy = true;
		expect(hub.agentBusyOn(ids)).toBe(true);
		expect(hub.agentBusyOn({ workspaceId: "ws", projectId: "site" })).toBe(false);
	});
});

describe("project events", () => {
	const site: ProjectRef = { workspaceId: "ws", projectId: "site", type: "website" };
	const other: ProjectRef = { workspaceId: "ws", projectId: "other", type: "app" };
	const poster: ProjectRef = { workspaceId: "ws", projectId: "poster", type: "canvas" };
	const setProject = (project: ProjectRef | null): ClientMessage => ({ type: "set_project", project });
	const changed: ProjectEvent["event"] = { kind: "files", added: [], changed: ["app/page.tsx"], removed: [], by: "agent" };

	test("go only to the tabs that have the project open, after its current state", async () => {
		const { hub, watches, eventsOf, sent } = await setup([fakeProvider("a", () => available())]);
		await hub.handleMessage(setProject(site), "tab-1");
		await hub.handleMessage(setProject(other), "tab-2");
		await hub.handleMessage(setProject(poster), "tab-3");
		await hub.handleMessage(setProject(site), "tab-4");
		// One watch per code project (website or web app); canvas projects have none.
		expect(watches.map((w) => w.dir)).toEqual(["/ws/ws/site", "/ws/ws/other"]);
		watches[0]?.emit(changed);

		expect(eventsOf("tab-1")).toEqual([
			{ project: "site", event: RUNNING },
			{ project: "site", event: COMPILED },
			{ project: "site", event: changed },
		]);
		// A tab that opens a watched project gets its current state too.
		expect(eventsOf("tab-4")).toEqual(eventsOf("tab-1"));
		expect(eventsOf("tab-2")).toEqual([
			{ project: "other", event: RUNNING },
			{ project: "other", event: COMPILED },
		]);
		expect(eventsOf("tab-3")).toEqual([]);
		expect(sent.some((m) => m.type === "project_event")).toBe(false);
	});

	test("stop when the last tab leaves the project, by switching or closing", async () => {
		const { hub, watches, eventsOf } = await setup([fakeProvider("a", () => available())]);
		await hub.handleMessage(setProject(site), "tab-1");
		await hub.handleMessage(setProject(site), "tab-2");
		await hub.handleMessage(setProject(other), "tab-1");
		expect(watches.map((w) => w.closed)).toEqual([false, false]);
		watches[0]?.emit(changed);
		expect(eventsOf("tab-1").filter((e) => e.event.kind === "files")).toEqual([]);

		hub.clientClosed("tab-2");
		expect(watches[0]?.closed).toBe(true);
		await hub.handleMessage(setProject(null), "tab-1");
		expect(watches[1]?.closed).toBe(true);
		// Announcing the same project again keeps its watch.
		await hub.handleMessage(setProject(site), "tab-1");
		await hub.handleMessage(setProject(site), "tab-1");
		expect(watches.map((w) => w.closed)).toEqual([true, true, false]);
	});

	test("aren't started for a tab that moved on while the project was looked up", async () => {
		const { hub, watches } = await setup([fakeProvider("a", () => available())]);
		const first = hub.handleMessage(setProject(site), "tab");
		const second = hub.handleMessage(setProject(other), "tab");
		await Promise.all([first, second]);
		expect(watches.map((w) => w.dir)).toEqual(["/ws/ws/other"]);

		const closing = hub.handleMessage(setProject(site), "gone-tab");
		hub.clientClosed("gone-tab");
		await closing;
		expect(watches).toHaveLength(1);
	});

	test("end with the hub", async () => {
		const { hub, watches } = await setup([fakeProvider("a", () => available())]);
		await hub.handleMessage(setProject(site), "tab");
		await hub.dispose();
		expect(watches[0]?.closed).toBe(true);
	});
});
