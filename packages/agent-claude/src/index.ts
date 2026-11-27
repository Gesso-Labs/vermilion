/**
 * The Claude Agent adapter: runs the design agent on the Claude Agent SDK with the user's own Anthropic API key.
 * See README.md for setup, isolation and limitations.
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { AgentProvider, AgentSession, ProviderStatus, SessionOptions } from "@design-studio/agent-core";
import { apiKeyFromEnv, findNativeBinary, NO_KEY_DETAIL, sdkVersion } from "./env.ts";
import { defaultModel, isThinkingLevel, listModels, PROVIDER, THINKING_LEVELS } from "./models.ts";
import { ClaudeSession } from "./session.ts";

export const claudeProvider: AgentProvider = {
	id: "claude",
	name: "Claude Agent",

	async detect(): Promise<ProviderStatus> {
		if (!apiKeyFromEnv()) return { available: false, detail: NO_KEY_DETAIL };
		if (!findNativeBinary()) {
			return {
				available: false,
				detail: `The Claude Agent SDK's native binary for ${process.platform}-${process.arch} is not installed; run bun install.`,
			};
		}
		return { available: true, detail: await sdkVersion() };
	},

	async createSession(options: SessionOptions): Promise<AgentSession> {
		const apiKey = apiKeyFromEnv();
		if (!apiKey) throw new Error(NO_KEY_DETAIL);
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
