import { describe, expect, test } from "bun:test";
import { ClientMessage, describeIssues, ServerMessage } from "../src/index.ts";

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
});

describe("ServerMessage", () => {
	test("requires the protocol version on state messages", () => {
		const state = {
			type: "state",
			harness: "omp",
			models: [],
			model: null,
			thinking: "auto",
			thinkingLevels: ["auto"],
			imageGen: false,
			busy: false,
		};
		expect(ServerMessage.safeParse(state).success).toBe(false);
		expect(ServerMessage.safeParse({ ...state, protocol: 1 }).success).toBe(true);
	});
});
