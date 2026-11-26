/** Converts omp session messages and tool results into the compact shapes the studio's chat panel renders. */
import type { ContentBlock, OmpMessage } from "./omp.ts";

/** The studio appends this block to user prompts; it is model context, not something to show back. */
export const STUDIO_CONTEXT = /\n*<studio_context>[\s\S]*?<\/studio_context>\s*$/;

export interface TranscriptItem {
	kind: "user" | "text" | "thinking" | "tool" | "error";
	text?: string;
	images?: unknown[];
	id?: string;
	name?: string;
	args?: unknown;
	intent?: string;
	status?: "running" | "done" | "error";
}

/** Shortens long strings (whole-artboard HTML) for display only; the model still gets the full arguments. */
export function compactArgs(args: unknown): unknown {
	if (typeof args === "string") return args.length > 1500 ? `${args.slice(0, 1500)}… (${args.length} chars)` : args;
	if (Array.isArray(args)) return args.map(compactArgs);
	if (args && typeof args === "object") return Object.fromEntries(Object.entries(args).map(([k, v]) => [k, compactArgs(v)]));
	return args;
}

export function summarizeResult(content: ContentBlock[] | undefined) {
	const blocks = content ?? [];
	const text = blocks
		.filter((c) => c.type === "text")
		.map((c) => c.text ?? "")
		.join("\n");
	return {
		text: text.length > 4000 ? `${text.slice(0, 4000)}…` : text,
		images: blocks
			.filter((c) => c.type === "image")
			.slice(0, 4)
			.map((c) => ({ data: c.data, mimeType: c.mimeType })),
	};
}

export function buildTranscript(messages: OmpMessage[]): TranscriptItem[] {
	const items: TranscriptItem[] = [];
	const tools = new Map<string, TranscriptItem>();
	for (const m of messages) {
		const content: ContentBlock[] = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content ?? [];
		if (m.role === "user") {
			items.push({
				kind: "user",
				text: content
					.filter((c) => c.type === "text")
					.map((c) => c.text ?? "")
					.join("\n")
					.replace(STUDIO_CONTEXT, ""),
				images: content.filter((c) => c.type === "image").map((c) => ({ data: c.data, mimeType: c.mimeType })),
			});
		} else if (m.role === "assistant") {
			for (const c of content) {
				if (c.type === "text" && c.text?.trim()) items.push({ kind: "text", text: c.text });
				else if (c.type === "thinking" && c.thinking?.trim()) items.push({ kind: "thinking", text: c.thinking });
				else if (c.type === "toolCall" && c.id) {
					const item: TranscriptItem = { kind: "tool", id: c.id, name: c.name, args: compactArgs(c.arguments), intent: c.intent, status: "running" };
					tools.set(c.id, item);
					items.push(item);
				}
			}
			if (m.stopReason === "error") items.push({ kind: "error", text: m.errorMessage ?? "The model returned an error." });
		} else if (m.role === "toolResult" && m.toolCallId) {
			const item = tools.get(m.toolCallId);
			if (item) Object.assign(item, { status: m.isError ? "error" : "done", ...summarizeResult(content) });
		}
	}
	return items;
}
