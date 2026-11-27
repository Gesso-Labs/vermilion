/**
 * The Claude Agent adapter: runs the design agent on the Claude Agent SDK with the user's own Anthropic API key.
 * See README.md for setup, isolation and limitations.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { AgentProvider, AgentSession, ProviderContext, ProviderStatus, SessionOptions } from "@design-studio/agent-core";
import { API_KEY_URL, findNativeBinary, NO_KEY_DETAIL, resolveApiKey, sdkVersion } from "./env.ts";
import { checkApiKey } from "./key-check.ts";
import { defaultModel, isThinkingLevel, listModels, PROVIDER, THINKING_LEVELS } from "./models.ts";
import { ClaudeSession } from "./session.ts";

export const claudeProvider: AgentProvider = {
	id: "claude",
	name: "Claude Agent",
	description: "Anthropic's Claude Agent SDK, on your own API key.",

	async detect(context: ProviderContext): Promise<ProviderStatus> {
		const resolved = resolveApiKey(context);
		const apiKey = { provider: "anthropic", set: resolved !== null, url: API_KEY_URL, source: resolved?.source ?? null } as const;
		if (!resolved) return { available: false, detail: NO_KEY_DETAIL, apiKey };
		if (!findNativeBinary()) {
			return {
				available: false,
				detail: `The Claude Agent SDK's native binary for ${process.platform}-${process.arch} is not installed; run bun install.`,
				apiKey,
			};
		}
		const [version, check] = await Promise.all([sdkVersion(), checkApiKey(resolved.key)]);
		if (check.result === "rejected") {
			const which = resolved.source === "env" ? "The API key in ANTHROPIC_API_KEY" : "That API key";
			return { available: false, detail: `${which} was rejected. Check it at console.anthropic.com.`, apiKey };
		}
		if (check.result === "unverified")
			return { available: true, detail: `${version}; couldn't verify the API key (${check.reason})`, apiKey };
		return { available: true, detail: version, apiKey };
	},

	async createSession(options: SessionOptions): Promise<AgentSession> {
		const resolved = resolveApiKey(options.context);
		if (!resolved) throw new Error(NO_KEY_DETAIL);
		const apiKey = resolved.key;
		const thinking = options.thinking || "auto";
		if (!isThinkingLevel(thinking)) throw new Error(`Unknown thinking level "${thinking}" (use ${THINKING_LEVELS.join(", ")})`);

		const [version, listed] = await Promise.all([sdkVersion(), listModels(apiKey)]);
		if (listed.error) console.warn(`[agent-claude] Could not list models (${listed.error}); offering the model aliases instead.`);
		const model = defaultModel(listed.models, options.model);
		const models = listed.models.some((m) => m.id === model)
			? listed.models
			: [{ provider: PROVIDER, id: model, name: model, vision: true }, ...listed.models];

		// The CLI's private config dir (sessions, caches); see buildEnv.
		const configDir = join(options.workDir, ".claude-agent");
		await mkdir(configDir, { recursive: true });
		return new ClaudeSession({ apiKey, version, models, model, thinking, configDir, options });
	},
};
