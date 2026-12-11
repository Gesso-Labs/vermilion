import { describe, expect, test } from "bun:test";
import {
	ClientMessage,
	describeIssues,
	EXTERNAL_TEXT_LIMIT,
	ExternalActivity,
	ExternalSession,
	PROTOCOL_VERSION,
	ProjectEvent,
	ServerMessage,
	StateMessage,
} from "../src/index.ts";

describe("ClientMessage", () => {
	test("accepts a prompt and defaults its images", () => {
		const msg = ClientMessage.parse({ type: "prompt", text: "Make it bolder" });
		expect(msg).toEqual({ type: "prompt", text: "Make it bolder", images: [] });
	});

	test("rejects non-image attachments", () => {
		const result = ClientMessage.safeParse({ type: "prompt", text: "x", images: [{ data: "AAAA", mimeType: "text/html" }] });
		expect(result.success).toBe(false);
	});

	test("rejects unknown message types with a readable reason", () => {
		const result = ClientMessage.safeParse({ type: "shell", command: "rm -rf /" });
		expect(result.success).toBe(false);
		if (!result.success) expect(describeIssues(result.error)).toContain("type");
	});

	test("accepts a tool result carrying rendered images", () => {
		const msg = ClientMessage.parse({
			type: "tool_result",
			id: "abc",
			result: { text: "Rendered", images: [{ data: "AAAA", mimeType: "image/jpeg" }] },
		});
		expect(msg.type).toBe("tool_result");
	});

	test("accepts set_agent with an id and rejects an empty or missing one", () => {
		expect(ClientMessage.parse({ type: "set_agent", id: "claude" })).toEqual({ type: "set_agent", id: "claude" });
		expect(ClientMessage.safeParse({ type: "set_agent", id: "" }).success).toBe(false);
		expect(ClientMessage.safeParse({ type: "set_agent" }).success).toBe(false);
		expect(ClientMessage.safeParse({ type: "set_agent", id: 3 }).success).toBe(false);
	});

	test("accepts set_api_key, trimming the key, and null to remove it", () => {
		expect(ClientMessage.parse({ type: "set_api_key", provider: "anthropic", key: "  sk-ant-abc \n" })).toEqual({
			type: "set_api_key",
			provider: "anthropic",
			key: "sk-ant-abc",
		});
		expect(ClientMessage.parse({ type: "set_api_key", provider: "anthropic", key: null })).toEqual({
			type: "set_api_key",
			provider: "anthropic",
			key: null,
		});
	});

	test("rejects set_api_key for other providers, blank, missing or over-long keys", () => {
		const reject = (msg: unknown) => expect(ClientMessage.safeParse(msg).success).toBe(false);
		reject({ type: "set_api_key", provider: "openai", key: "sk-abc" });
		reject({ type: "set_api_key", provider: "anthropic", key: "   " });
		reject({ type: "set_api_key", provider: "anthropic", key: "" });
		reject({ type: "set_api_key", provider: "anthropic" });
		reject({ type: "set_api_key", provider: "anthropic", key: 42 });
		reject({ type: "set_api_key", provider: "anthropic", key: "k".repeat(513) });
		expect(ClientMessage.safeParse({ type: "set_api_key", provider: "anthropic", key: "k".repeat(512) }).success).toBe(true);
	});

	test("accepts refresh_agents", () => {
		expect(ClientMessage.parse({ type: "refresh_agents" })).toEqual({ type: "refresh_agents" });
	});

	test("accepts set_project with a project or null", () => {
		const project = { workspaceId: "my-workspace", projectId: "launch-site", type: "website" } as const;
		expect(ClientMessage.parse({ type: "set_project", project })).toEqual({ type: "set_project", project });
		expect(ClientMessage.parse({ type: "set_project", project: null })).toEqual({ type: "set_project", project: null });
	});

	test("rejects set_project without a project, with an unknown type or with empty or over-long ids", () => {
		const project = { workspaceId: "ws", projectId: "p", type: "canvas" };
		for (const bad of [
			{ type: "set_project" },
			{ type: "set_project", project: { ...project, type: "slides" } },
			{ type: "set_project", project: { ...project, workspaceId: "" } },
			{ type: "set_project", project: { ...project, projectId: "x".repeat(81) } },
			{ type: "set_project", project: { workspaceId: "ws", projectId: "p" } },
		]) {
			expect(ClientMessage.safeParse(bad).success).toBe(false);
		}
	});
});

describe("ServerMessage", () => {
	const idle = {
		type: "state",
		protocol: PROTOCOL_VERSION,
		agent: null,
		agents: [
			{ id: "omp", name: "omp", description: "Your omp setup.", available: false, detail: "Install omp" },
			{
				id: "claude",
				name: "Claude Agent",
				description: "Your own API key.",
				available: false,
				detail: "Add your key",
				apiKey: { provider: "anthropic", set: false, url: "https://console.anthropic.com/settings/keys" },
			},
		],
		harness: "",
		models: [],
		model: null,
		thinking: "",
		thinkingLevels: [],
		imageGen: false,
		busy: false,
		transcript: [],
	};

	test("is protocol version 6", () => {
		expect(PROTOCOL_VERSION).toBe(6);
	});

	test("accepts a state without a running agent", () => {
		expect(ServerMessage.parse(idle)).toEqual(StateMessage.parse(idle));
	});

	test("accepts a state with a running agent", () => {
		const running = {
			...idle,
			agent: { id: "omp", name: "omp" },
			harness: "omp 19.1.1",
			models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Claude Sonnet 5", vision: true }],
			model: { provider: "anthropic", id: "claude-sonnet-5" },
			thinking: "medium",
			thinkingLevels: ["off", "low", "medium", "high"],
		};
		expect(ServerMessage.safeParse(running).success).toBe(true);
	});

	test("requires the protocol version, the agent and the agent list on state messages", () => {
		const { protocol: _protocol, ...noProtocol } = idle;
		const { agent: _agent, ...noAgent } = idle;
		const { agents: _agents, ...noAgents } = idle;
		expect(ServerMessage.safeParse(noProtocol).success).toBe(false);
		expect(ServerMessage.safeParse(noAgent).success).toBe(false);
		expect(ServerMessage.safeParse(noAgents).success).toBe(false);
	});

	test("rejects agents without a description or with another key provider", () => {
		const [omp, claude] = idle.agents;
		const { description: _description, ...noDescription } = omp ?? {};
		expect(ServerMessage.safeParse({ ...idle, agents: [noDescription] }).success).toBe(false);
		const otherProvider = { ...claude, apiKey: { provider: "openai", set: true, url: "https://example.com" } };
		expect(ServerMessage.safeParse({ ...idle, agents: [otherProvider] }).success).toBe(false);
	});
});

describe("project_event", () => {
	const project = { workspaceId: "ws", projectId: "site" };
	const event = (e: unknown) => ({ type: "project_event", project, event: e });

	test("accepts every kind of live change", () => {
		const events = [
			{ kind: "files", added: ["app/about/page.tsx"], changed: ["app/page.tsx"], removed: [], by: "agent" },
			{ kind: "pages", pages: [{ route: "/", file: "app/page.tsx" }] },
			{ kind: "dev", state: "running", url: "http://127.0.0.1:4500", error: null },
			{ kind: "compile", state: "error", message: "Unexpected token", file: "app/page.tsx", line: 14 },
			{ kind: "compile", state: "compiling", message: null, file: null, line: null },
			{ kind: "log", lines: ["✓ Compiled in 32ms"] },
		];
		for (const e of events) expect(ServerMessage.parse(event(e))).toEqual(ProjectEvent.parse(event(e)));
	});

	test("rejects unknown authors and states, fractional lines and more than 50 log lines", () => {
		const bad = [
			{ kind: "files", added: [], changed: [], removed: [], by: "robot" },
			{ kind: "dev", state: "paused", url: null, error: null },
			{ kind: "compile", state: "error", message: "x", file: "app/page.tsx", line: 1.5 },
			{ kind: "log", lines: Array.from({ length: 51 }, () => "x") },
			{ kind: "watching" },
		];
		for (const e of bad) expect(ServerMessage.safeParse(event(e)).success).toBe(false);
	});

	test("names the project by workspace and project id", () => {
		const log = { kind: "log", lines: [] };
		expect(ServerMessage.safeParse({ type: "project_event", project: { workspaceId: "ws" }, event: log }).success).toBe(false);
		expect(ServerMessage.safeParse({ type: "project_event", event: log }).success).toBe(false);
	});
});

describe("outside agents", () => {
	const project = { workspaceId: "ws", projectId: "launch-site" };
	const start = {
		type: "external_activity",
		project,
		session: "a1b2c3d4",
		client: "Claude Code",
		phase: "start",
		id: "call-1",
		name: "code_write_file",
		args: { path: "app/page.tsx" },
	};

	test("accepts a tool call's start and its end with text and images", () => {
		expect(ServerMessage.parse(start)).toEqual(ExternalActivity.parse(start));
		const end = {
			...start,
			phase: "end",
			isError: false,
			text: "Wrote app/page.tsx",
			images: [{ data: "AAAA", mimeType: "image/png" }],
		};
		expect(ServerMessage.parse(end)).toEqual(ExternalActivity.parse(end));
	});

	test("rejects text over the limit, unknown phases and activity without a project", () => {
		const reject = (msg: unknown) => expect(ServerMessage.safeParse(msg).success).toBe(false);
		expect(ServerMessage.safeParse({ ...start, phase: "end", text: "x".repeat(EXTERNAL_TEXT_LIMIT) }).success).toBe(true);
		reject({ ...start, phase: "end", text: "x".repeat(EXTERNAL_TEXT_LIMIT + 1) });
		reject({ ...start, phase: "middle" });
		const { project: _project, ...withoutProject } = start;
		reject(withoutProject);
	});

	test("accepts a session joining and leaving a project", () => {
		for (const state of ["connected", "disconnected"]) {
			const msg = { type: "external_session", project, session: "a1b2c3d4", client: "Cursor", state };
			expect(ServerMessage.parse(msg)).toEqual(ExternalSession.parse(msg));
		}
		expect(ServerMessage.safeParse({ type: "external_session", project, session: "a", client: "Cursor", state: "idle" }).success).toBe(
			false,
		);
	});
});
