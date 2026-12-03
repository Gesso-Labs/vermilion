/* Which editor this page runs (StartOptions.mode) and what that means for the agent's tool calls. DOM-free. */
import type { ClientMessage, ToolOutput } from "@design-studio/protocol";
import type { StartOptions } from "./api";

export type StudioMode = NonNullable<StartOptions["mode"]>;

let mode: StudioMode = "canvas";

/** The mode the editor was started in ("canvas" until then). */
export const studioMode = (): StudioMode => mode;

export function setStudioMode(next: StudioMode) {
	mode = next;
}

/** The answer to every design tool call in agent-only mode (website and app projects). */
export const AGENT_ONLY_TOOL_ERROR =
	"This is a website project: design tools only work on canvas projects. Use the code tools (code_read_file, code_edit_file, site_screenshot…).";

/**
 * The studio's `tool_result` for a `tool_call`: runs it on the canvas, or, in agent-only mode, refuses it
 * at once (there is no design to work on).
 */
export async function answerToolCall(
	call: { id: string; name: string; args: unknown },
	currentMode: StudioMode,
	run: (name: string, args: unknown) => Promise<ToolOutput>,
): Promise<Extract<ClientMessage, { type: "tool_result" }>> {
	if (currentMode === "agent-only") return { type: "tool_result", id: call.id, error: AGENT_ONLY_TOOL_ERROR };
	try {
		return { type: "tool_result", id: call.id, result: await run(call.name, call.args) };
	} catch (err) {
		return { type: "tool_result", id: call.id, error: (err instanceof Error && err.message) || String(err) };
	}
}
