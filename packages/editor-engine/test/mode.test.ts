/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { AGENT_ONLY_TOOL_ERROR, answerToolCall } from "../src/mode";

const call = { id: "t1", name: "design_write", args: { html: "<div></div>" } };

describe("answerToolCall", () => {
	test("agent-only mode refuses design tools at once, pointing at the code tools", async () => {
		let ran = false;
		const answer = await answerToolCall(call, "agent-only", async () => {
			ran = true;
			return { text: "done" };
		});
		expect(ran).toBe(false);
		expect(answer).toEqual({ type: "tool_result", id: "t1", error: AGENT_ONLY_TOOL_ERROR });
		expect(AGENT_ONLY_TOOL_ERROR).toBe(
			"This is a website project: design tools only work on canvas projects. Use the code tools (code_read_file, code_edit_file, site_screenshot…).",
		);
	});

	test("canvas mode runs the tool and reports its result or error", async () => {
		expect(await answerToolCall(call, "canvas", async (name) => ({ text: `ran ${name}` }))).toEqual({
			type: "tool_result",
			id: "t1",
			result: { text: "ran design_write" },
		});
		const failed = await answerToolCall(call, "canvas", async () => {
			throw new Error("No layer layer-9.");
		});
		expect(failed).toEqual({ type: "tool_result", id: "t1", error: "No layer layer-9." });
	});
});
