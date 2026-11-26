/**
 * The message protocol between the studio (browser) and the agent server, over one WebSocket.
 *
 * Both sides validate what they receive with these schemas. Bump PROTOCOL_VERSION on any breaking
 * change; the server reports it in every `state` message and the studio refuses a mismatch.
 */
import { z } from "zod";

export const PROTOCOL_VERSION = 1;

export const ImageData = z.object({
	/** Base64 without the `data:` prefix. */
	data: z.string(),
	mimeType: z.string().startsWith("image/"),
});
export type ImageData = z.infer<typeof ImageData>;

/** What a design tool returns after running in the studio. */
export const ToolOutput = z.object({
	text: z.string(),
	images: z.array(ImageData).optional(),
	details: z.unknown().optional(),
});
export type ToolOutput = z.infer<typeof ToolOutput>;

// ---------- Studio → server ----------

export const ClientMessage = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("prompt"),
		text: z.string(),
		images: z.array(ImageData).max(20).default([]),
		/** Studio context (artboard, selection) appended to the prompt for the model only. */
		context: z.string().optional(),
	}),
	z.object({ type: z.literal("abort") }),
	z.object({ type: z.literal("new_chat") }),
	z.object({ type: z.literal("set_model"), provider: z.string(), id: z.string() }),
	z.object({ type: z.literal("set_thinking"), level: z.string() }),
	/** The studio's answer to a `tool_call`. */
	z.object({
		type: z.literal("tool_result"),
		id: z.string(),
		result: ToolOutput.optional(),
		error: z.string().optional(),
	}),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- Server → studio ----------

export const ModelInfo = z.object({
	provider: z.string(),
	id: z.string(),
	name: z.string(),
	/** Whether the model accepts images (it can see its own renders). */
	vision: z.boolean(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

export const TranscriptItem = z.object({
	kind: z.enum(["user", "text", "thinking", "tool", "error"]),
	text: z.string().optional(),
	images: z.array(ImageData).optional(),
	id: z.string().optional(),
	name: z.string().optional(),
	args: z.unknown().optional(),
	intent: z.string().optional(),
	status: z.enum(["running", "done", "error"]).optional(),
});
export type TranscriptItem = z.infer<typeof TranscriptItem>;

export const StateMessage = z.object({
	type: z.literal("state"),
	protocol: z.number().int(),
	harness: z.string(),
	models: z.array(ModelInfo),
	model: z.object({ provider: z.string(), id: z.string() }).nullable(),
	thinking: z.string(),
	thinkingLevels: z.array(z.string()),
	imageGen: z.boolean(),
	busy: z.boolean(),
	/** Present when the whole chat should be redrawn (connect, new chat). */
	transcript: z.array(TranscriptItem).optional(),
});
export type StateMessage = z.infer<typeof StateMessage>;

export const ServerMessage = z.discriminatedUnion("type", [
	StateMessage,
	/** Asks the studio to run a design tool; answered with a `tool_result`. */
	z.object({ type: z.literal("tool_call"), id: z.string(), name: z.string(), args: z.unknown() }),
	z.object({ type: z.literal("run_start") }),
	z.object({ type: z.literal("run_end"), cost: z.number(), tokens: z.number() }),
	z.object({ type: z.literal("text_delta"), delta: z.string() }),
	z.object({ type: z.literal("thinking_delta"), delta: z.string() }),
	z.object({ type: z.literal("assistant_end") }),
	z.object({
		type: z.literal("tool_start"),
		id: z.string(),
		name: z.string(),
		args: z.unknown(),
		intent: z.string().optional(),
	}),
	z.object({
		type: z.literal("tool_end"),
		id: z.string(),
		name: z.string(),
		isError: z.boolean(),
		text: z.string(),
		images: z.array(ImageData),
	}),
	z.object({ type: z.literal("notice"), text: z.string() }),
	z.object({ type: z.literal("error"), message: z.string() }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/** Human-readable summary of a schema failure, for error replies. */
export function describeIssues(error: z.ZodError): string {
	return error.issues.map((i) => `${i.path.join(".") || "message"}: ${i.message}`).join("; ");
}
