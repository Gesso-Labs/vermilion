import { describe, expect, test } from "bun:test";
import { compactArgs } from "@design-studio/agent-core";
import { buildTranscript, summarizeResult } from "../src/transcript.ts";

describe("buildTranscript", () => {
	test("hides studio context, pairs tool calls with results and keeps errors", () => {
		const items = buildTranscript([
			{
				role: "user",
				content: [
					{ type: "text", text: "Make it pop\n\n<studio_context>\nArtboard: 1080×1080\n</studio_context>" },
					{ type: "image", data: "AAAA", mimeType: "image/png" },
				],
			},
			{
				role: "assistant",
				content: [
					{ type: "thinking", thinking: "Plan first." },
					{ type: "toolCall", id: "t1", name: "design_render", arguments: { annotate: true } },
				],
			},
			{ role: "toolResult", toolCallId: "t1", content: [{ type: "text", text: "Rendered" }] },
			{ role: "assistant", content: [{ type: "text", text: "Done." }], stopReason: "error", errorMessage: "Rate limited" },
		]);
		expect(items).toEqual([
			{ kind: "user", text: "Make it pop", images: [{ data: "AAAA", mimeType: "image/png" }] },
			{ kind: "thinking", text: "Plan first." },
			{
				kind: "tool",
				id: "t1",
				name: "design_render",
				args: { annotate: true },
				intent: undefined,
				status: "done",
				text: "Rendered",
				images: [],
			},
			{ kind: "text", text: "Done." },
			{ kind: "error", text: "Rate limited" },
		]);
	});
});

describe("compactArgs", () => {
	test("shortens long strings for display, at any depth", () => {
		const html = "x".repeat(2000);
		const out = compactArgs({ html, nested: [{ html }] }) as { html: string; nested: { html: string }[] };
		expect(out.html).toEndWith("… (2000 chars)");
		expect(out.nested[0].html.length).toBeLessThan(1600);
	});
});

describe("summarizeResult", () => {
	test("caps text and keeps at most four valid images", () => {
		const images = Array.from({ length: 6 }, () => ({ type: "image", data: "AAAA", mimeType: "image/jpeg" }));
		const result = summarizeResult([
			{ type: "text", text: "y".repeat(5000) },
			...images,
			{ type: "image", data: "", mimeType: "image/png" },
		]);
		expect(result.text.length).toBe(4001);
		expect(result.images).toHaveLength(4);
	});
});
