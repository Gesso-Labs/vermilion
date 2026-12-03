/**
 * Exposes the design tools to the Claude Agent SDK through an in-process MCP server, and the tool-name and
 * result conversions between MCP and the studio.
 */
import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { type AgentTool, errorText, type ToolExecutor } from "@design-studio/agent-core";
import type { ImageData, ToolOutput } from "@design-studio/protocol";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Name of the in-process MCP server; the model sees its tools as `mcp__studio__<tool>`. */
export const MCP_SERVER_NAME = "studio";
const MCP_PREFIX = `mcp__${MCP_SERVER_NAME}__`;

/**
 * The Claude Agent built-in tools the agent keeps: web search and its task list for planning (the bundled CLI's
 * successor to TodoWrite). Everything else (shell, files, subagents, skills, …) is off.
 */
export const BUILTIN_TOOLS = ["WebSearch", "TaskCreate", "TaskGet", "TaskList", "TaskUpdate"] as const;

export const mcpToolName = (name: string): string => `${MCP_PREFIX}${name}`;

/** `mcp__studio__design_read` → `design_read`; other names (built-ins) are returned unchanged. */
export const plainToolName = (name: string): string => (name.startsWith(MCP_PREFIX) ? name.slice(MCP_PREFIX.length) : name);

/** Appended to the system prompt so the plain tool names it uses map onto the prefixed names the model sees. */
export function toolNameNote(tools: AgentTool[]): string {
	const example = tools[0]?.name ?? "design_read";
	return [
		"## Tool names",
		`Your studio tools are served over MCP, so their names carry the prefix \`${MCP_PREFIX}\`: wherever these instructions name a tool such as \`${example}\`, call \`${mcpToolName(example)}\`.`,
		"Your web search tool is `WebSearch`. For multi-step work, keep a short plan with the task list tools (`TaskCreate`, `TaskUpdate`, `TaskList`, `TaskGet`).",
		"You have no shell or general file tools: canvas designs exist only in the studio and website code only in the project, reachable through the design_*, code_* and site_* tools.",
	].join("\n");
}

/** Converts a studio tool output into an MCP tool result (text, then images). */
export function toMcpResult(output: ToolOutput): CallToolResult {
	return {
		content: [
			{ type: "text", text: output.text },
			...(output.images ?? []).map((i) => ({ type: "image" as const, data: i.data, mimeType: i.mimeType })),
		],
	};
}

export const mcpErrorResult = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

/** The MCP handler's `extra` argument is typed `unknown` by the SDK; take its abort signal when it has one. */
function signalOf(extra: unknown): AbortSignal | undefined {
	if (typeof extra !== "object" || extra === null || !("signal" in extra)) return undefined;
	return extra.signal instanceof AbortSignal ? extra.signal : undefined;
}

/** Runs one tool call through the executor and converts the outcome, errors included, into an MCP result. */
export async function runTool(execute: ToolExecutor, name: string, args: unknown, extra: unknown): Promise<CallToolResult> {
	try {
		return toMcpResult(await execute(name, args, signalOf(extra)));
	} catch (err) {
		return mcpErrorResult(errorText(err) || `${name} failed.`);
	}
}

/** A fresh in-process MCP server with every design tool. Create one per query: a server instance serves one connection. */
export function createStudioServer(tools: AgentTool[], execute: ToolExecutor): McpSdkServerConfigWithInstance {
	return createSdkMcpServer({
		name: MCP_SERVER_NAME,
		version: "1.0.0",
		// Built-in tool search is disabled, so the tools must always be in the prompt.
		alwaysLoad: true,
		tools: tools.map((t) => tool(t.name, t.description, t.input.shape, (args, extra) => runTool(execute, t.name, args, extra))),
	});
}

/** The CLI adds a note with the path where it saved each tool-result image; model context, not something to show. */
const IMAGE_SOURCE_NOTE = /^\[Image:? source: [^\]\n]*\]$/;

/** Text and images of a tool result as the CLI reports it back (Anthropic `tool_result` content), for display. */
export function toolResultContent(content: string | ReadonlyArray<{ type: string; text?: unknown; source?: unknown }> | undefined): {
	text: string;
	images: ImageData[];
} {
	if (content === undefined) return { text: "", images: [] };
	if (typeof content === "string") return { text: content, images: [] };
	const texts: string[] = [];
	const images: ImageData[] = [];
	for (const block of content) {
		if (block.type === "text" && typeof block.text === "string") {
			if (!IMAGE_SOURCE_NOTE.test(block.text.trim())) texts.push(block.text);
		} else if (block.type === "image") {
			const image = base64Image(block.source);
			if (image) images.push(image);
		}
	}
	return { text: texts.join("\n"), images };
}

function base64Image(source: unknown): ImageData | null {
	if (typeof source !== "object" || source === null) return null;
	if (!("type" in source) || source.type !== "base64" || !("data" in source) || !("media_type" in source)) return null;
	const { data, media_type } = source;
	return typeof data === "string" && typeof media_type === "string" && media_type.startsWith("image/")
		? { data, mimeType: media_type }
		: null;
}
