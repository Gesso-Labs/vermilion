import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { buildEnv, findNativeBinary, NO_KEY_DETAIL, sdkVersion } from "../src/env.ts";
import { claudeProvider } from "../src/index.ts";
import { defaultModel, FALLBACK_MODELS, thinkingOptions } from "../src/models.ts";
import { toUserMessage } from "../src/session.ts";

describe("detect", () => {
	let saved: string | undefined;
	beforeEach(() => {
		saved = process.env.ANTHROPIC_API_KEY;
	});
	afterEach(() => {
		if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
		else process.env.ANTHROPIC_API_KEY = saved;
	});

	test("is unavailable without ANTHROPIC_API_KEY", async () => {
		delete process.env.ANTHROPIC_API_KEY;
		expect(await claudeProvider.detect()).toEqual({ available: false, detail: NO_KEY_DETAIL });
		process.env.ANTHROPIC_API_KEY = "   ";
		expect(await claudeProvider.detect()).toEqual({ available: false, detail: NO_KEY_DETAIL });
	});

	test("reports the SDK version with a key (no network)", async () => {
		process.env.ANTHROPIC_API_KEY = "sk-ant-test";
		const version = await sdkVersion();
		expect(version).toMatch(/^\d+\.\d+\.\d+/);
		expect(await claudeProvider.detect()).toEqual({ available: true, detail: version });
	});

	test("createSession refuses to start without a key", async () => {
		delete process.env.ANTHROPIC_API_KEY;
		await expect(
			claudeProvider.createSession({ tools: [], execute: async () => ({ text: "" }), systemPrompt: "", workDir: "." }),
		).rejects.toThrow(NO_KEY_DETAIL);
	});

	test("identifies as Claude Agent", () => {
		expect(claudeProvider.id).toBe("claude");
		expect(claudeProvider.name).toBe("Claude Agent");
	});
});

describe("environment", () => {
	test("pins the API key and a private config dir and drops other credentials", () => {
		const env = buildEnv("sk-ant-mine", "/tmp/cfg", {
			PATH: "/bin",
			HTTPS_PROXY: "http://proxy",
			ANTHROPIC_API_KEY: "sk-ant-other",
			ANTHROPIC_AUTH_TOKEN: "bearer",
			ANTHROPIC_BASE_URL: "https://gateway.example",
			ANTHROPIC_MODEL: "claude-opus-5",
			CLAUDE_CODE_OAUTH_TOKEN: "oauth",
			CLAUDE_CODE_USE_BEDROCK: "1",
			CLAUDE_CONFIG_DIR: "/home/me/.claude",
			CLAUDECODE: "1",
			AWS_BEARER_TOKEN_BEDROCK: "aws",
			UNSET: undefined,
		});
		expect(env).toEqual({
			PATH: "/bin",
			HTTPS_PROXY: "http://proxy",
			ANTHROPIC_BASE_URL: "https://gateway.example",
			ANTHROPIC_API_KEY: "sk-ant-mine",
			CLAUDE_CONFIG_DIR: "/tmp/cfg",
			CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
			CLAUDE_AGENT_SDK_CLIENT_APP: "design-studio",
		});
	});

	test("finds the native Claude Code binary for this platform", () => {
		expect(findNativeBinary()).toBeString();
		expect(findNativeBinary("plan9", "mips")).toBeNull();
	});
});

describe("models and thinking", () => {
	test("defaults to the requested model, else the newest Sonnet", () => {
		const models = [
			{ provider: "anthropic", id: "claude-opus-5", name: "Claude Opus 5", vision: true },
			{ provider: "anthropic", id: "claude-sonnet-5", name: "Claude Sonnet 5", vision: true },
		];
		expect(defaultModel(models, undefined)).toBe("claude-sonnet-5");
		expect(defaultModel(models, "claude-opus-5")).toBe("claude-opus-5");
		expect(defaultModel(FALLBACK_MODELS, undefined)).toBe("sonnet");
	});

	test("maps thinking levels to SDK options", () => {
		expect(thinkingOptions("off")).toEqual({ thinking: { type: "disabled" } });
		expect(thinkingOptions("auto")).toEqual({ thinking: { type: "adaptive", display: "summarized" } });
		expect(thinkingOptions("high")).toEqual({ thinking: { type: "adaptive", display: "summarized" }, effort: "high" });
	});
});

describe("prompts", () => {
	test("builds an SDK user message with images first and drops unsupported image types", () => {
		const { message, dropped } = toUserMessage({
			text: "Use this logo",
			images: [
				{ data: "AAA", mimeType: "image/png" },
				{ data: "BBB", mimeType: "image/svg+xml" },
			],
		});
		expect(dropped).toEqual(["image/svg+xml"]);
		expect(message).toEqual({
			type: "user",
			parent_tool_use_id: null,
			message: {
				role: "user",
				content: [
					{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } },
					{ type: "text", text: "Use this logo" },
				],
			},
		});
	});
});
