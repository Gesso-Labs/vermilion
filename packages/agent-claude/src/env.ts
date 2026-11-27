/**
 * Credentials, environment and install checks for the Claude Agent SDK.
 *
 * The agent must run on the user's own Anthropic API key only. The SDK spawns the bundled Claude Code CLI, which
 * would otherwise also pick up a claude.ai login (`~/.claude/.credentials.json`), OAuth tokens, cloud-provider
 * switches and user settings. We therefore hand it a scrubbed environment with the key set explicitly and a
 * private config directory, so no login or settings of the user's own Claude Code install are visible to it.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ProviderContext } from "@design-studio/agent-core";
import { z } from "zod";

export const NO_KEY_DETAIL = "Add your Anthropic API key (console.anthropic.com) to use the Claude Agent.";

/** Where users create API keys. */
export const API_KEY_URL = "https://console.anthropic.com/settings/keys";

const SDK_PACKAGE = "@anthropic-ai/claude-agent-sdk";

/** The key the agent uses: ANTHROPIC_API_KEY from the environment wins over the key the user saved in the studio. */
export function resolveApiKey(
	context: ProviderContext,
	env: Record<string, string | undefined> = process.env,
): { key: string; source: "env" | "saved" } | null {
	const fromEnv = env.ANTHROPIC_API_KEY?.trim();
	if (fromEnv) return { key: fromEnv, source: "env" };
	const saved = context.apiKeys.anthropic?.trim();
	return saved ? { key: saved, source: "saved" } : null;
}

/**
 * The complete environment for the CLI process (the SDK's `env` option replaces, not merges, the inherited one).
 * Keeps PATH, HOME, proxies etc.; drops every ANTHROPIC_* / CLAUDE* variable except ANTHROPIC_BASE_URL (credentials,
 * OAuth tokens, Bedrock/Vertex/Foundry switches, model overrides) and the Bedrock bearer token; pins the key and config dir.
 */
export function buildEnv(
	apiKey: string,
	configDir: string,
	base: Record<string, string | undefined> = process.env,
): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(base)) {
		const upper = name.toUpperCase();
		const family = upper.startsWith("ANTHROPIC_") || upper.startsWith("CLAUDE");
		const scrubbed = upper === "AWS_BEARER_TOKEN_BEDROCK" || (family && upper !== "ANTHROPIC_BASE_URL");
		if (value !== undefined && !scrubbed) env[name] = value;
	}
	env.ANTHROPIC_API_KEY = apiKey;
	// A private config dir: no claude.ai login, user settings, memory or MCP config from the user's Claude Code.
	env.CLAUDE_CONFIG_DIR = configDir;
	// No telemetry, error reporting or auto-update traffic; only Anthropic API calls.
	env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
	env.CLAUDE_AGENT_SDK_CLIENT_APP = "design-studio";
	return env;
}

function sdkDir(): string {
	return dirname(fileURLToPath(import.meta.resolve(SDK_PACKAGE)));
}

const PackageJson = z.object({ version: z.string() });

/** The installed Claude Agent SDK version, e.g. "0.3.332". */
export async function sdkVersion(): Promise<string> {
	const parsed = PackageJson.safeParse(await Bun.file(join(sdkDir(), "package.json")).json());
	return parsed.success ? parsed.data.version : "unknown";
}

/**
 * The native Claude Code binary the SDK spawns. It ships as an optional per-platform package
 * (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`), resolved the same way the SDK does. Null when missing.
 */
export function findNativeBinary(platform: string = process.platform, arch: string = process.arch): string | null {
	const pkg = `${SDK_PACKAGE}-${platform === "android" ? "linux" : platform}-${arch}`;
	const candidates = platform === "linux" ? [pkg, `${pkg}-musl`] : platform === "android" ? [`${pkg}-android`] : [pkg];
	const binary = platform === "win32" ? "claude.exe" : "claude";
	const from = sdkDir();
	for (const candidate of candidates) {
		try {
			return Bun.resolveSync(`${candidate}/${binary}`, from);
		} catch {
			// Not installed for this platform variant; try the next.
		}
	}
	return null;
}
