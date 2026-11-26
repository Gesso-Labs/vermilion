/** SDK messages as the Claude Agent SDK emits them, built against its types (shapes from SDK 0.3.332). */
import type {
	NonNullableUsage,
	SDKAssistantMessage,
	SDKAssistantMessageError,
	SDKPartialAssistantMessage,
	SDKResultError,
	SDKResultSuccess,
	SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { ToolResultBlockParam } from "@anthropic-ai/sdk/resources";
import type { BetaContentBlock, BetaRawMessageStreamEvent, BetaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages.mjs";

const SESSION = "6f0c1d2e-0000-4000-8000-000000000001";

const betaUsage = (input: number, output: number): BetaUsage => ({
	cache_creation: null,
	cache_creation_input_tokens: 0,
	cache_read_input_tokens: 0,
	inference_geo: null,
	input_tokens: input,
	iterations: null,
	output_tokens: output,
	server_tool_use: null,
	service_tier: "standard",
	speed: "standard",
});

export function usage(input: number, output: number, cacheRead = 0): NonNullableUsage {
	return {
		cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
		cache_creation_input_tokens: 0,
		cache_read_input_tokens: cacheRead,
		inference_geo: "us",
		input_tokens: input,
		iterations: [],
		output_tokens: output,
		server_tool_use: { web_fetch_requests: 0, web_search_requests: 0 },
		service_tier: "standard",
		speed: "standard",
	};
}

export function assistant(messageId: string, content: BetaContentBlock[], error?: SDKAssistantMessageError): SDKAssistantMessage {
	return {
		type: "assistant",
		message: {
			id: messageId,
			container: null,
			content,
			context_management: null,
			model: "claude-sonnet-5",
			role: "assistant",
			stop_details: null,
			stop_reason: null,
			stop_sequence: null,
			type: "message",
			usage: betaUsage(10, 5),
		},
		parent_tool_use_id: null,
		uuid: crypto.randomUUID(),
		session_id: SESSION,
		...(error ? { error } : {}),
	};
}

export const text = (value: string): BetaContentBlock => ({ type: "text", text: value, citations: null });
export const thinking = (value: string): BetaContentBlock => ({ type: "thinking", thinking: value, signature: "sig" });
export const toolUse = (id: string, name: string, input: unknown): BetaContentBlock => ({ type: "tool_use", id, name, input });

export function stream(event: BetaRawMessageStreamEvent): SDKPartialAssistantMessage {
	return { type: "stream_event", event, parent_tool_use_id: null, uuid: crypto.randomUUID(), session_id: SESSION };
}

export const messageStart = (messageId: string): SDKPartialAssistantMessage =>
	stream({ type: "message_start", message: assistant(messageId, []).message });
export const textDelta = (value: string): SDKPartialAssistantMessage =>
	stream({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: value } });
export const thinkingDelta = (value: string): SDKPartialAssistantMessage =>
	stream({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: value } });
export const messageStop = (): SDKPartialAssistantMessage => stream({ type: "message_stop" });

export function toolResult(toolUseId: string, content: ToolResultBlockParam["content"], isError = false): SDKUserMessage {
	return {
		type: "user",
		message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content, is_error: isError }] },
		parent_tool_use_id: null,
		session_id: SESSION,
	};
}

export function success(totalCost: number, turnUsage: NonNullableUsage, extra: Partial<SDKResultSuccess> = {}): SDKResultSuccess {
	return {
		type: "result",
		subtype: "success",
		duration_ms: 1000,
		duration_api_ms: 900,
		is_error: false,
		num_turns: 1,
		result: "Done.",
		stop_reason: "end_turn",
		total_cost_usd: totalCost,
		usage: turnUsage,
		modelUsage: {},
		permission_denials: [],
		uuid: crypto.randomUUID(),
		session_id: SESSION,
		...extra,
	};
}

export function failure(totalCost: number, errors: string[], extra: Partial<SDKResultError> = {}): SDKResultError {
	return {
		type: "result",
		subtype: "error_during_execution",
		duration_ms: 1000,
		duration_api_ms: 900,
		is_error: true,
		num_turns: 1,
		stop_reason: null,
		total_cost_usd: totalCost,
		usage: usage(0, 0),
		modelUsage: {},
		permission_denials: [],
		errors,
		uuid: crypto.randomUUID(),
		session_id: SESSION,
		...extra,
	};
}
