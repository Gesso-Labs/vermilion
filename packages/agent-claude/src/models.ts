/** The model list and thinking levels of the Claude Agent adapter. */
import type { EffortLevel, Options } from "@anthropic-ai/claude-agent-sdk";
import Anthropic from "@anthropic-ai/sdk";
import type { ModelInfo } from "@design-studio/protocol";

export const PROVIDER = "anthropic";

/**
 * Used when the model list cannot be fetched. These are the CLI's own aliases, which it resolves to the current
 * model of each family, so they stay valid as models are released.
 */
export const FALLBACK_MODELS: ModelInfo[] = [
	{ provider: PROVIDER, id: "sonnet", name: "Claude Sonnet (latest)", vision: true },
	{ provider: PROVIDER, id: "opus", name: "Claude Opus (latest)", vision: true },
	{ provider: PROVIDER, id: "haiku", name: "Claude Haiku (latest)", vision: true },
];

/** The Claude models the key can use, newest first, or `FALLBACK_MODELS` when the API cannot be reached. */
export async function listModels(apiKey: string): Promise<{ models: ModelInfo[]; error?: string }> {
	try {
		// The key is passed explicitly and the bearer token disabled, so no other credential from the environment is used.
		const client = new Anthropic({ apiKey, authToken: null, timeout: 10_000, maxRetries: 1 });
		const models: ModelInfo[] = [];
		for await (const m of client.models.list({ limit: 100 })) {
			if (m.id.startsWith("claude-")) models.push({ provider: PROVIDER, id: m.id, name: m.display_name || m.id, vision: true });
		}
		return models.length ? { models } : { models: FALLBACK_MODELS, error: "The API returned no Claude models." };
	} catch (err) {
		return { models: FALLBACK_MODELS, error: err instanceof Error ? err.message : String(err) };
	}
}

/** `requested` when given, else the newest Sonnet (a good balance of quality, speed and cost for design work). */
export function defaultModel(models: ModelInfo[], requested: string | undefined): string {
	return requested || models.find((m) => m.id.includes("sonnet"))?.id || models[0]?.id || "sonnet";
}

export const THINKING_LEVELS = ["auto", "off", "low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export function isThinkingLevel(level: string): level is ThinkingLevel {
	return (THINKING_LEVELS as readonly string[]).includes(level);
}

/**
 * Query options for a thinking level. Current Claude models think adaptively: `auto` leaves the depth to the model,
 * `low`/`medium`/`high` set the SDK's effort level (which steers how much it thinks), `off` disables thinking.
 * Thinking is shown summarized, so the studio can stream it.
 */
export function thinkingOptions(level: ThinkingLevel): Pick<Options, "thinking" | "effort"> {
	if (level === "off") return { thinking: { type: "disabled" } };
	const thinking = { type: "adaptive", display: "summarized" } as const;
	return level === "auto" ? { thinking } : { thinking, effort: level satisfies EffortLevel };
}
