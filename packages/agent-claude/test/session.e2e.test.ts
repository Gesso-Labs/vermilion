/**
 * End to end through the real SDK and its bundled Claude Code binary, against a fake Anthropic API on localhost:
 * no API key, no network. Checks what reaches the API (key, system prompt, tools, model, thinking) and the events.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent, AgentSession } from "@design-studio/agent-core";
import { z } from "zod";
import { findNativeBinary } from "../src/env.ts";
import { claudeProvider } from "../src/index.ts";

const KEY = "sk-ant-api03-offline-test";

interface ApiRequest {
	key: string | null;
	auth: string | null;
	body: Record<string, unknown>;
}

const usage = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

function sse(model: string, blocks: Record<string, unknown>[], deltas: Record<string, unknown>[], stopReason: string): Response {
	const events = [
		{
			type: "message_start",
			message: {
				id: `msg_${crypto.randomUUID()}`,
				type: "message",
				role: "assistant",
				model,
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage,
			},
		},
		...blocks.flatMap((block, index) => [
			{ type: "content_block_start", index, content_block: block },
			{ type: "content_block_delta", index, delta: deltas[index] },
			{ type: "content_block_stop", index },
		]),
		{ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20 } },
		{ type: "message_stop" },
	];
	return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream" },
	});
}

/** A model that calls design_read once per user prompt, then answers. */
function fakeApi(requests: ApiRequest[]) {
	return Bun.serve({
		port: 0,
		async fetch(req) {
			const url = new URL(req.url);
			if (url.pathname.startsWith("/v1/models")) {
				return Response.json({
					data: [
						{ type: "model", id: "claude-sonnet-5", display_name: "Claude Sonnet 5", created_at: "2026-01-01T00:00:00Z" },
						{ type: "model", id: "claude-opus-5", display_name: "Claude Opus 5", created_at: "2026-01-01T00:00:00Z" },
					],
					has_more: false,
					first_id: "claude-sonnet-5",
					last_id: "claude-opus-5",
				});
			}
			const body = z.record(z.string(), z.unknown()).parse(await req.json());
			requests.push({ key: req.headers.get("x-api-key"), auth: req.headers.get("authorization"), body });
			const model = String(body.model);
			if (!body.stream) {
				return Response.json({
					id: "msg_side",
					type: "message",
					role: "assistant",
					model,
					content: [{ type: "text", text: "ok" }],
					stop_reason: "end_turn",
					stop_sequence: null,
					usage,
				});
			}
			const users = z
				.array(z.object({ role: z.string() }).loose())
				.parse(body.messages)
				.filter((m) => m.role === "user");
			if (!JSON.stringify(users.at(-1)).includes("tool_result")) {
				return sse(
					model,
					[
						{ type: "text", text: "" },
						{ type: "tool_use", id: `toolu_${requests.length}`, name: "mcp__studio__design_read", input: {} },
					],
					[
						{ type: "text_delta", text: "Let me look." },
						{ type: "input_json_delta", partial_json: '{"include_html": false}' },
					],
					"tool_use",
				);
			}
			return sse(model, [{ type: "text", text: "" }], [{ type: "text_delta", text: "Done." }], "end_turn");
		},
	});
}

const binary = findNativeBinary();

describe.skipIf(!binary)("Claude Agent session against a local fake API", () => {
	const requests: ApiRequest[] = [];
	const events: AgentEvent[] = [];
	const executed: unknown[] = [];
	const saved = { key: process.env.ANTHROPIC_API_KEY, url: process.env.ANTHROPIC_BASE_URL };
	let server: ReturnType<typeof fakeApi>;
	let workDir: string;
	let session: AgentSession;
	/** When set, design tool calls signal `started` and wait for `release`. */
	let hold: { started: PromiseWithResolvers<void>; release: PromiseWithResolvers<void> } | null = null;
	function holdTools() {
		const gate = { started: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
		hold = gate;
		return gate;
	}
	function releaseTools(gate: NonNullable<typeof hold>) {
		hold = null;
		gate.release.resolve();
	}
	let lastSignal: AbortSignal | undefined;
	let runEnded: () => void = () => {};

	async function run(act: () => Promise<void>): Promise<void> {
		const { promise, resolve } = Promise.withResolvers<void>();
		runEnded = resolve;
		events.length = 0;
		await act();
		await promise;
	}

	beforeAll(async () => {
		server = fakeApi(requests);
		process.env.ANTHROPIC_API_KEY = KEY;
		process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.port}`;
		workDir = await mkdtemp(join(tmpdir(), "agent-claude-e2e-"));
		session = await claudeProvider.createSession({
			tools: [
				{
					name: "design_read",
					label: "Read design",
					description: "Read the design.",
					input: z.object({ include_html: z.boolean().optional() }),
				},
			],
			execute: async (_name, args, signal) => {
				executed.push(args);
				lastSignal = signal;
				const gate = hold;
				if (gate) {
					gate.started.resolve();
					await gate.release.promise;
				}
				return { text: "Artboard 1080x1350, no layers." };
			},
			systemPrompt: "You are the design agent of a test.",
			workDir,
			context: { apiKeys: {} },
			thinking: "high",
		});
		session.subscribe((e) => {
			events.push(e);
			if (e.type === "run_end") runEnded();
		});
	});

	afterAll(async () => {
		await session?.dispose();
		server?.stop(true);
		if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY;
		else process.env.ANTHROPIC_API_KEY = saved.key;
		if (saved.url === undefined) delete process.env.ANTHROPIC_BASE_URL;
		else process.env.ANTHROPIC_BASE_URL = saved.url;
		await rm(workDir, { recursive: true, force: true }).catch(() => {});
	});

	test("lists models with the key and reports state", () => {
		const state = session.state();
		expect(state.harness).toMatch(/^Claude Agent SDK \d/);
		expect(state.models.map((m) => m.id)).toEqual(["claude-sonnet-5", "claude-opus-5"]);
		expect(state.model).toEqual({ provider: "anthropic", id: "claude-sonnet-5" });
		expect(state.tools).toEqual(["design_read", "WebSearch", "TaskCreate", "TaskGet", "TaskList", "TaskUpdate"]);
		expect(state.busy).toBe(false);
	});

	test("runs a turn with a design tool call", async () => {
		await run(() =>
			session.prompt({ text: "What is on the artboard?\n\n<studio_context>\nnothing selected\n</studio_context>", images: [] }),
		);
		expect(events.map((e) => e.type)).toEqual([
			"run_start",
			"text_delta",
			"tool_draft",
			"tool_start",
			"assistant_end",
			"tool_end",
			"text_delta",
			"assistant_end",
			"run_end",
		]);
		expect(events).toContainEqual({ type: "tool_start", id: expect.any(String), name: "design_read", args: { include_html: false } });
		expect(events).toContainEqual(
			expect.objectContaining({ type: "tool_end", name: "design_read", isError: false, text: "Artboard 1080x1350, no layers." }),
		);
		expect(executed).toEqual([{ include_html: false }]);

		const turn = requests.filter((r) => r.body.stream);
		expect(turn.length).toBe(2);
		for (const r of requests) {
			expect(r.key).toBe(KEY);
			expect(r.auth).toBeNull();
		}
		const first = turn[0]?.body ?? {};
		const system = JSON.stringify(first.system);
		expect(system).toContain("You are the design agent of a test.");
		expect(system).toContain("mcp__studio__design_read");
		expect(system).not.toContain("Claude Code");
		expect(
			z
				.array(z.object({ name: z.string() }).loose())
				.parse(first.tools)
				.map((t) => t.name)
				.sort(),
		).toEqual(["TaskCreate", "TaskGet", "TaskList", "TaskUpdate", "WebSearch", "mcp__studio__design_read"].sort());
		expect(first.model).toBe("claude-sonnet-5");
		expect(first.thinking).toEqual({ type: "adaptive", display: "summarized" });
		expect(first.output_config).toEqual({ effort: "high" });

		expect(session.transcript().map((i) => i.kind)).toEqual(["user", "text", "tool", "text"]);
		expect(session.transcript()[0]).toEqual({ kind: "user", text: "What is on the artboard?", images: [] });
	}, 30_000);

	test("steers a running turn: a prompt sent during a tool call reaches the same turn", async () => {
		const gate = holdTools();
		const before = requests.length;
		await run(async () => {
			await session.prompt({ text: "Make it blue", images: [] });
			await gate.started.promise;
			await session.prompt({ text: "Actually make it red", images: [] });
			// The real CLI process reads the steering message from its stdin asynchronously and nothing reports its
			// arrival, so give it a moment before the tool returns.
			await Bun.sleep(300);
			releaseTools(gate);
		});
		expect(executed.length).toBe(2);
		expect(events.filter((e) => e.type === "run_start").length).toBe(1);
		const after = requests.slice(before).filter((r) => r.body.stream);
		expect(after.length).toBe(2);
		expect(JSON.stringify(after[1]?.body.messages)).toContain("Actually make it red");
	}, 30_000);

	test("switches model and thinking for the following turns", async () => {
		await session.setModel("anthropic", "claude-opus-5");
		await session.setThinking("off");
		const before = requests.length;
		await run(() => session.prompt({ text: "Follow-up", images: [] }));
		const turn = requests.slice(before).filter((r) => r.body.stream);
		expect(turn[0]?.body.model).toBe("claude-opus-5");
		expect(turn[0]?.body.thinking).toEqual({ type: "disabled" });
		// Follow-ups keep the conversation.
		expect(JSON.stringify(turn[0]?.body.messages)).toContain("What is on the artboard?");
		expect(session.state()).toMatchObject({ model: { id: "claude-opus-5" }, thinking: "off" });
	}, 30_000);

	test("abort stops a run without an error", async () => {
		const gate = holdTools();
		await run(async () => {
			await session.prompt({ text: "Slow one", images: [] });
			await gate.started.promise;
			await session.abort();
			releaseTools(gate);
		});
		expect(events.some((e) => e.type === "error")).toBe(false);
		expect(events).toContainEqual(expect.objectContaining({ type: "tool_end", isError: true }));
		expect(session.state().busy).toBe(false);
		// The interrupt cancels the MCP call, which aborts the signal handed to the executor.
		expect(lastSignal?.aborted).toBe(true);
	}, 30_000);

	test("new chat starts an empty conversation", async () => {
		await session.newChat();
		expect(session.transcript()).toEqual([]);
		const before = requests.length;
		await run(() => session.prompt({ text: "Fresh start", images: [] }));
		const first = requests.slice(before).find((r) => r.body.stream);
		const messages = JSON.stringify(first?.body.messages);
		expect(messages).toContain("Fresh start");
		expect(messages).not.toContain("What is on the artboard?");
	}, 30_000);
});
