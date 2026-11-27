import { describe, expect, test } from "bun:test";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent } from "@design-studio/agent-core";
import { ConversationMapper } from "../src/mapper.ts";
import {
	assistant,
	failure,
	messageStart,
	messageStop,
	success,
	text,
	textDelta,
	thinking,
	thinkingDelta,
	toolResult,
	toolUse,
	usage,
} from "./fixtures.ts";

const PNG = { data: "iVBORw0KGgo=", mimeType: "image/png" };

function run(mapper: ConversationMapper, messages: SDKMessage[]): AgentEvent[] {
	return messages.flatMap((m) => mapper.handle(m));
}

describe("ConversationMapper", () => {
	test("streams a turn with thinking, text and a design tool call", () => {
		const m = new ConversationMapper();
		m.addUser({ text: "Make a poster\n\n<studio_context>\nartboard 1080x1350\n</studio_context>", images: [PNG] });
		const events = [
			...m.startRun(),
			...run(m, [
				messageStart("msg_1"),
				thinkingDelta("Plan the "),
				thinkingDelta("layout."),
				assistant("msg_1", [thinking("Plan the layout.")]),
				textDelta("Reading "),
				textDelta("the design."),
				assistant("msg_1", [text("Reading the design.")]),
				assistant("msg_1", [toolUse("toolu_1", "mcp__studio__design_read", { include_html: true })]),
				messageStop(),
				toolResult("toolu_1", [
					{ type: "text", text: "Artboard 1080x1350" },
					{ type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
				]),
				messageStart("msg_2"),
				textDelta("Done."),
				assistant("msg_2", [text("Done.")]),
				messageStop(),
				success(0.05, usage(1000, 200, 300)),
			]),
		];
		expect(events).toEqual([
			{ type: "run_start" },
			{ type: "thinking_delta", delta: "Plan the " },
			{ type: "thinking_delta", delta: "layout." },
			{ type: "text_delta", delta: "Reading " },
			{ type: "text_delta", delta: "the design." },
			{ type: "tool_start", id: "toolu_1", name: "design_read", args: { include_html: true } },
			{ type: "assistant_end" },
			{ type: "tool_end", id: "toolu_1", name: "design_read", isError: false, text: "Artboard 1080x1350", images: [PNG] },
			{ type: "text_delta", delta: "Done." },
			{ type: "assistant_end" },
			{ type: "run_end", cost: 0.05, tokens: 1500 },
		]);
		expect(m.busy).toBe(false);
		expect(m.transcript).toEqual([
			{ kind: "user", text: "Make a poster", images: [PNG] },
			{ kind: "thinking", text: "Plan the layout." },
			{ kind: "text", text: "Reading the design." },
			{
				kind: "tool",
				id: "toolu_1",
				name: "design_read",
				args: { include_html: true },
				status: "done",
				text: "Artboard 1080x1350",
				images: [PNG],
			},
			{ kind: "text", text: "Done." },
		]);
	});

	test("emits whole blocks as deltas when partial messages are missing", () => {
		const m = new ConversationMapper();
		const events = run(m, [assistant("msg_1", [thinking("Hmm."), text("Hello!")]), success(0.01, usage(10, 5))]);
		expect(events).toEqual([
			{ type: "run_start" },
			{ type: "thinking_delta", delta: "Hmm." },
			{ type: "text_delta", delta: "Hello!" },
			{ type: "assistant_end" },
			{ type: "run_end", cost: 0.01, tokens: 15 },
		]);
	});

	test("reports cost per run from the query's cumulative total", () => {
		const m = new ConversationMapper();
		m.startRun();
		const first = run(m, [success(0.1, usage(100, 10))]);
		m.startRun();
		const second = run(m, [success(0.25, usage(200, 20))]);
		expect(first.at(-1)).toEqual({ type: "run_end", cost: 0.1, tokens: 110 });
		const last = second.at(-1);
		expect(last?.type).toBe("run_end");
		if (last?.type === "run_end") {
			expect(last.cost).toBeCloseTo(0.15);
			expect(last.tokens).toBe(220);
		}
	});

	test("keeps the run going while steering prompts are queued", () => {
		const m = new ConversationMapper();
		m.startRun();
		const queued = run(m, [success(0.1, usage(100, 10), { queued_turn_count: 1 })]);
		expect(queued.some((e) => e.type === "run_end")).toBe(false);
		expect(m.busy).toBe(true);
		const done = run(m, [assistant("msg_2", [text("Changed it.")]), success(0.2, usage(50, 5))]);
		const last = done.at(-1);
		expect(last?.type).toBe("run_end");
		if (last?.type === "run_end") {
			expect(last.cost).toBeCloseTo(0.2);
			expect(last.tokens).toBe(165);
		}
	});

	test("restarts a run when the CLI starts a turn on its own (a queued prompt after the result)", () => {
		const m = new ConversationMapper();
		expect(run(m, [messageStart("msg_9")])).toEqual([{ type: "run_start" }]);
		expect(m.busy).toBe(true);
	});

	test("maps failed tool results and keeps the plain name of built-in tools", () => {
		const m = new ConversationMapper();
		const events = run(m, [
			assistant("msg_1", [toolUse("toolu_1", "WebSearch", { query: "sneaker photos" })]),
			toolResult("toolu_1", "Search failed", true),
		]);
		expect(events).toContainEqual({ type: "tool_start", id: "toolu_1", name: "WebSearch", args: { query: "sneaker photos" } });
		expect(events).toContainEqual({ type: "tool_end", id: "toolu_1", name: "WebSearch", isError: true, text: "Search failed", images: [] });
		expect(m.transcript.at(-1)).toMatchObject({ kind: "tool", status: "error", text: "Search failed" });
	});

	test("compacts long tool arguments and caps tool results for display", () => {
		const m = new ConversationMapper();
		const html = "<div>".repeat(1000);
		const events = run(m, [
			assistant("msg_1", [toolUse("toolu_1", "mcp__studio__design_write", { html })]),
			toolResult("toolu_1", "x".repeat(5000)),
		]);
		const start = events.find((e) => e.type === "tool_start");
		expect(start?.type === "tool_start" && JSON.stringify(start.args)).toContain("… (5000 chars)");
		const end = events.find((e) => e.type === "tool_end");
		expect(end?.type === "tool_end" && end.text.length).toBe(4001);
	});

	test("reports an API error once, from the synthetic assistant message and the result", () => {
		const m = new ConversationMapper();
		const events = run(m, [
			assistant("msg_err", [text("Invalid API key · Fix external API key")], "authentication_failed"),
			success(0, usage(0, 0), { is_error: true, result: "Invalid API key · Fix external API key" }),
		]);
		expect(events.filter((e) => e.type === "error")).toEqual([{ type: "error", message: "Invalid API key · Fix external API key" }]);
		expect(m.transcript).toEqual([{ kind: "error", text: "Invalid API key · Fix external API key" }]);
	});

	test("does not report the error result of a user interrupt and closes running tools", () => {
		const m = new ConversationMapper();
		run(m, [assistant("msg_1", [toolUse("toolu_1", "mcp__studio__design_render", {})])]);
		m.markAborted();
		const events = run(m, [failure(0.02, ["Request was aborted."], { terminal_reason: "aborted_tools" })]);
		expect(events.some((e) => e.type === "error")).toBe(false);
		expect(events).toContainEqual(expect.objectContaining({ type: "tool_end", id: "toolu_1", isError: true }));
		expect(events.at(-1)).toEqual({ type: "run_end", cost: 0.02, tokens: 0 });
	});

	test("reports execution errors and ends the run", () => {
		const m = new ConversationMapper();
		m.startRun();
		const events = run(m, [failure(0, [], { subtype: "error_max_turns" })]);
		expect(events).toEqual([
			{ type: "error", message: "The agent stopped: it reached the maximum number of turns." },
			{ type: "run_end", cost: 0, tokens: 0 },
		]);
	});

	test("a zeroed result after a crash does not reset the cost baseline", () => {
		const m = new ConversationMapper();
		m.startRun();
		run(m, [success(0.3, usage(1, 1))]);
		m.startRun();
		run(m, [failure(0, ["boom"])]);
		m.startRun();
		const events = run(m, [success(0.4, usage(1, 1))]);
		const last = events.at(-1);
		if (last?.type !== "run_end") throw new Error("expected run_end");
		expect(last.cost).toBeCloseTo(0.1);
	});

	test("endRun closes an interrupted run", () => {
		const m = new ConversationMapper();
		run(m, [messageStart("msg_1"), assistant("msg_1", [toolUse("toolu_1", "mcp__studio__design_lint", {})])]);
		expect(m.endRun("The Claude Agent process stopped.")).toEqual([
			{ type: "assistant_end" },
			{ type: "tool_end", id: "toolu_1", name: "design_lint", isError: true, text: "The Claude Agent process stopped.", images: [] },
			{ type: "run_end", cost: 0, tokens: 0 },
		]);
		expect(m.busy).toBe(false);
	});

	test("ignores subagent messages", () => {
		const m = new ConversationMapper();
		const sub = { ...assistant("msg_s", [text("inner")]), parent_tool_use_id: "toolu_9" };
		expect(m.handle(sub)).toEqual([]);
		expect(m.transcript).toEqual([]);
	});
});
