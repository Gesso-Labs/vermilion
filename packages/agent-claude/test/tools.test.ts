import { describe, expect, test } from "bun:test";
import type { AgentTool, ToolExecutor } from "@design-studio/agent-core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import {
	createStudioServer,
	MCP_SERVER_NAME,
	mcpToolName,
	plainToolName,
	runTool,
	toMcpResult,
	toolNameNote,
	toolResultContent,
} from "../src/tools.ts";

const PNG = { data: "iVBORw0KGgo=", mimeType: "image/png" };

const TOOLS: AgentTool[] = [
	{
		name: "design_render",
		label: "Render design",
		description: "Render the artboard.",
		input: z.object({ max_size: z.number().optional(), layer_id: z.string().optional() }),
	},
	{ name: "design_undo", label: "Undo", description: "Undo the last change.", input: z.object({}) },
];

describe("tool names", () => {
	test("prefixes and strips the MCP server prefix", () => {
		expect(mcpToolName("design_read")).toBe("mcp__studio__design_read");
		expect(plainToolName("mcp__studio__design_read")).toBe("design_read");
		expect(plainToolName("WebSearch")).toBe("WebSearch");
		expect(plainToolName("mcp__other__design_read")).toBe("mcp__other__design_read");
	});

	test("the system prompt note maps plain names to prefixed ones", () => {
		const note = toolNameNote(TOOLS);
		expect(note).toContain("`design_render`");
		expect(note).toContain("`mcp__studio__design_render`");
		expect(note).toContain("WebSearch");
	});
});

describe("MCP results", () => {
	test("converts studio output to MCP text and image content", () => {
		expect(toMcpResult({ text: "Rendered.", images: [PNG] })).toEqual({
			content: [
				{ type: "text", text: "Rendered." },
				{ type: "image", data: PNG.data, mimeType: "image/png" },
			],
		});
	});

	test("turns executor errors into isError results", async () => {
		const execute: ToolExecutor = async () => {
			throw new Error("No layer with id x");
		};
		expect(await runTool(execute, "design_delete", { ids: ["x"] }, {})).toEqual({
			isError: true,
			content: [{ type: "text", text: "No layer with id x" }],
		});
	});

	test("passes the MCP request's abort signal to the executor", async () => {
		const controller = new AbortController();
		let received: AbortSignal | undefined;
		const execute: ToolExecutor = async (_name, _args, signal) => {
			received = signal;
			return { text: "ok" };
		};
		await runTool(execute, "design_undo", {}, { signal: controller.signal, requestId: 1 });
		expect(received).toBe(controller.signal);
		await runTool(execute, "design_undo", {}, undefined);
		expect(received).toBeUndefined();
	});

	test("reads text and base64 images from tool_result content", () => {
		expect(toolResultContent("plain")).toEqual({ text: "plain", images: [] });
		expect(toolResultContent(undefined)).toEqual({ text: "", images: [] });
		expect(
			toolResultContent([
				{ type: "text", text: "a" },
				{ type: "image", source: { type: "base64", media_type: "image/png", data: PNG.data } },
				{ type: "image", source: { type: "url", url: "https://example.com/x.png" } },
				{ type: "text", text: "b" },
				{ type: "text", text: "[Image: source: C:\\Temp\\tool-results\\mcp-studio-blob-1.png]" },
			]),
		).toEqual({ text: "a\nb", images: [PNG] });
	});
});

describe("in-process MCP server", () => {
	test("lists the design tools with their schemas and runs calls through the executor", async () => {
		const calls: { name: string; args: unknown }[] = [];
		const execute: ToolExecutor = async (name, args) => {
			calls.push({ name, args });
			if (name === "design_undo") throw new Error("Nothing to undo");
			return { text: "Rendered.", images: [PNG] };
		};
		const server = createStudioServer(TOOLS, execute);
		expect(server.type).toBe("sdk");
		expect(server.name).toBe(MCP_SERVER_NAME);

		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		const client = new Client({ name: "test", version: "1.0.0" });
		await Promise.all([server.instance.connect(serverTransport), client.connect(clientTransport)]);
		try {
			const { tools } = await client.listTools();
			expect(tools.map((t) => t.name)).toEqual(["design_render", "design_undo"]);
			expect(tools[0]?.inputSchema.properties).toHaveProperty("max_size");
			expect(tools[0]?.description).toBe("Render the artboard.");

			expect(await client.callTool({ name: "design_render", arguments: { max_size: 512 } })).toMatchObject({
				content: [
					{ type: "text", text: "Rendered." },
					{ type: "image", data: PNG.data, mimeType: "image/png" },
				],
			});
			expect(calls).toEqual([{ name: "design_render", args: { max_size: 512 } }]);

			expect(await client.callTool({ name: "design_undo", arguments: {} })).toMatchObject({
				isError: true,
				content: [{ type: "text", text: "Nothing to undo" }],
			});
		} finally {
			await client.close();
		}
	});
});
