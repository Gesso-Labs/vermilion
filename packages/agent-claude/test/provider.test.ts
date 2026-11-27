import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { Server } from "bun";
import { API_KEY_URL, buildEnv, findNativeBinary, NO_KEY_DETAIL, resolveApiKey, sdkVersion } from "../src/env.ts";
import { claudeProvider } from "../src/index.ts";
import { defaultModel, FALLBACK_MODELS, thinkingOptions } from "../src/models.ts";
import { toUserMessage } from "../src/session.ts";

const NO_SAVED_KEY = { apiKeys: {} };
const saved = (key: string) => ({ apiKeys: { anthropic: key } });

describe("detect", () => {
	/** A fake Models API: keys starting with sk-ant-good are accepted, -bad rejected (401), -banned forbidden (403), -flaky get a 503. */
	const requests: string[] = [];
	let api: Server<undefined>;
	let env: { key: string | undefined; url: string | undefined };
	let version: string;

	beforeAll(async () => {
		version = await sdkVersion();
		api = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch(req) {
				const key = req.headers.get("x-api-key") ?? "";
				requests.push(key);
				const error = (status: number, type: string) => Response.json({ type: "error", error: { type, message: type } }, { status });
				if (key.startsWith("sk-ant-bad")) return error(401, "authentication_error");
				if (key.startsWith("sk-ant-banned")) return error(403, "permission_error");
				if (key.startsWith("sk-ant-flaky")) return error(503, "overloaded_error");
				const model = { type: "model", id: "claude-sonnet-5", display_name: "Claude Sonnet 5", created_at: "2026-01-01T00:00:00Z" };
				return Response.json({ data: [model], has_more: false, first_id: model.id, last_id: model.id });
			},
		});
	});
	afterAll(() => api.stop(true));

	beforeEach(() => {
		env = { key: process.env.ANTHROPIC_API_KEY, url: process.env.ANTHROPIC_BASE_URL };
		delete process.env.ANTHROPIC_API_KEY;
		process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.port}`;
		requests.length = 0;
	});
	afterEach(() => {
		for (const [name, value] of [
			["ANTHROPIC_API_KEY", env.key],
			["ANTHROPIC_BASE_URL", env.url],
		] as const) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	});

	test("is unavailable without a key and says where to get one", async () => {
		const apiKey = { provider: "anthropic", set: false, url: API_KEY_URL, source: null } as const;
		expect(await claudeProvider.detect(NO_SAVED_KEY)).toEqual({ available: false, detail: NO_KEY_DETAIL, apiKey });
		process.env.ANTHROPIC_API_KEY = "   ";
		expect(await claudeProvider.detect(saved("  "))).toEqual({ available: false, detail: NO_KEY_DETAIL, apiKey });
		expect(requests).toEqual([]);
	});

	test("uses the saved key, checks it once and reports the SDK version", async () => {
		expect(version).toMatch(/^\d+\.\d+\.\d+/);
		const expected = {
			available: true,
			detail: version,
			apiKey: { provider: "anthropic", set: true, url: API_KEY_URL, source: "saved" },
		} as const;
		expect(await claudeProvider.detect(saved("sk-ant-good-1"))).toEqual(expected);
		expect(await claudeProvider.detect(saved("sk-ant-good-1"))).toEqual(expected);
		expect(requests).toEqual(["sk-ant-good-1"]);
	});

	test("reports a rejected key as unavailable", async () => {
		for (const key of ["sk-ant-bad-1", "sk-ant-banned-1"]) {
			const status = await claudeProvider.detect(saved(key));
			expect(status.available).toBe(false);
			expect(status.detail).toBe("That API key was rejected. Check it at console.anthropic.com.");
		}
		await claudeProvider.detect(saved("sk-ant-bad-1"));
		expect(requests).toEqual(["sk-ant-bad-1", "sk-ant-banned-1"]);
	});

	test("ANTHROPIC_API_KEY wins over the saved key", async () => {
		process.env.ANTHROPIC_API_KEY = "sk-ant-bad-env";
		const status = await claudeProvider.detect(saved("sk-ant-good-2"));
		expect(status).toEqual({
			available: false,
			detail: "The API key in ANTHROPIC_API_KEY was rejected. Check it at console.anthropic.com.",
			apiKey: { provider: "anthropic", set: true, url: API_KEY_URL, source: "env" },
		});
		expect(requests).toEqual(["sk-ant-bad-env"]);
		expect(resolveApiKey(saved("sk-ant-saved"), { ANTHROPIC_API_KEY: " sk-ant-env " })).toEqual({ key: "sk-ant-env", source: "env" });
		expect(resolveApiKey(saved(" sk-ant-saved "), {})).toEqual({ key: "sk-ant-saved", source: "saved" });
	});

	test("stays available when the key can't be verified, and checks again next time", async () => {
		const first = await claudeProvider.detect(saved("sk-ant-flaky-1"));
		expect(first.available).toBe(true);
		expect(first.detail).toStartWith(`${version}; couldn't verify the API key (`);
		await claudeProvider.detect(saved("sk-ant-flaky-1"));
		expect(requests).toEqual(["sk-ant-flaky-1", "sk-ant-flaky-1"]);
	});

	test("stays available when the API can't be reached", async () => {
		const closed = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
		process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${closed.port}`;
		await closed.stop(true);
		const status = await claudeProvider.detect(saved("sk-ant-good-offline"));
		expect(status.available).toBe(true);
		expect(status.detail).toStartWith(`${version}; couldn't verify the API key (`);
	}, 15_000);

	test("createSession refuses to start without a key", async () => {
		await expect(
			claudeProvider.createSession({
				tools: [],
				execute: async () => ({ text: "" }),
				systemPrompt: "",
				workDir: ".",
				context: NO_SAVED_KEY,
			}),
		).rejects.toThrow(NO_KEY_DETAIL);
	});

	test("identifies as Claude Agent", () => {
		expect(claudeProvider.id).toBe("claude");
		expect(claudeProvider.name).toBe("Claude Agent");
		expect(claudeProvider.description).not.toBe("");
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
