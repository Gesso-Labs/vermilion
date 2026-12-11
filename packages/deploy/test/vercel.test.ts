import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createVercelProvider, DeployError, type DeployProgress, firstBuildError } from "../src/index.ts";
import { createFakeVercel, FAKE_TOKEN, type FakeVercel } from "../src/testing/fake-vercel.ts";

describe("Vercel provider", () => {
	let dir: string;
	let fake: FakeVercel;
	const put = async (rel: string, content: string) => {
		await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
		await writeFile(path.join(dir, rel), content);
	};
	const provider = (token = FAKE_TOKEN, teamId?: string) =>
		createVercelProvider({ token, teamId, apiUrl: "https://vercel.test", fetch: fake.fetch, pollMs: 1, retryMs: 1 });

	async function failure(promise: Promise<unknown>): Promise<DeployError> {
		try {
			await promise;
		} catch (err) {
			if (err instanceof DeployError) return err;
			throw err;
		}
		throw new Error("expected a DeployError");
	}

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-vercel-"));
		fake = createFakeVercel({ buildPolls: 2 });
		await put("package.json", "{}");
		await put("app/page.tsx", "page");
		await put("app/copy.tsx", "page");
		await put(".env.local", "SECRET=1");
		await put("node_modules/next/index.js", "next");
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("uploads only what Vercel lacks, once per content, then builds in production and streams the log", async () => {
		const events: DeployProgress[] = [];
		const result = await provider().deploy(dir, { name: "launch-abc123", onProgress: (e) => events.push(e) });
		expect(result.url).toBe("https://launch-abc123.vercel.app");
		expect(result.inspectUrl).toStartWith("https://vercel.com/");
		// Two files with the same content: one upload.
		expect(fake.uploads).toHaveLength(2);
		const [deployment] = fake.deployments;
		expect(deployment?.files.map((f) => f.file).sort()).toEqual(["app/copy.tsx", "app/page.tsx", "package.json"]);
		expect(deployment?.target).toBe("production");
		expect(deployment?.framework).toBe("nextjs");
		expect(events.filter((e) => e.phase === "uploading").at(-1)).toEqual({ phase: "uploading", done: 2, total: 2 });
		const log = events.flatMap((e) => (e.phase === "log" ? e.lines : []));
		expect(log).toContain("✓ Compiled successfully");
		// Each line once, though the log was read on every poll.
		expect(new Set(log).size).toBe(log.length);

		// Again, unchanged: nothing to upload, same Vercel project.
		const again = await provider().deploy(dir, { name: "launch-abc123", projectId: result.projectId ?? undefined });
		expect(fake.uploads).toHaveLength(2);
		expect(again.projectId).toBe(result.projectId);
		expect(fake.deployments[1]?.projectId).toBe(result.projectId ?? "");
	});

	test("checks the account and the team", async () => {
		expect(await provider().account()).toEqual({ name: "Ada Lovelace", team: null });
		expect(await provider(FAKE_TOKEN, "team_fake").account()).toEqual({ name: "Ada Lovelace", team: "Analytical Engines" });
		const bad = await failure(provider("wrong").account());
		expect(bad.code).toBe("auth");
		expect(bad.message).toContain("didn't accept the token");
		expect(bad.message).not.toContain("wrong");
		expect((await failure(provider(FAKE_TOKEN, "team_nope").account())).code).toBe("auth");
	});

	test("a failed build reports its first error lines", async () => {
		fake.config.outcome = "ERROR";
		const error = await failure(provider().deploy(dir, { name: "launch-abc123" }));
		expect(error.code).toBe("build");
		expect(error.detail).toStartWith("Failed to compile.");
		expect(error.detail).toContain("Type error: Type 'number' is not assignable to type 'string'.");
	});

	test("maps quota, payment and outages to messages a person can act on", async () => {
		fake.failNext(
			"POST /v13/deployments",
			429,
			{
				error: { code: "rate_limited", message: "Rate limit", limit: { reset: Math.floor(Date.now() / 1000) + 3 * 3600 } },
			},
			1,
			{ "Retry-After": "10800" },
		);
		const limit = await failure(provider().deploy(dir, { name: "x-1" }));
		expect(limit.code).toBe("limit");
		expect(limit.message).toContain("in about 3 hours");

		fake.failNext("POST /v13/deployments", 402, { error: { code: "payment_required", message: "Payment" } });
		expect((await failure(provider().deploy(dir, { name: "x-1" }))).code).toBe("payment");

		// Brief outages are retried.
		fake.failNext("POST /v13/deployments", 503, undefined, 1, { "Retry-After": "0" });
		expect((await provider().deploy(dir, { name: "x-1" })).url).toBe("https://x-1.vercel.app");

		fake.failNext("POST /v13/deployments", 503, undefined, 10, { "Retry-After": "0" });
		const down = await failure(provider().deploy(dir, { name: "x-1" }));
		expect(down.code).toBe("host");
		expect(down.message).toContain("Vercel is having trouble");
	});

	test("a site deleted on Vercel is published as a new one", async () => {
		const result = await provider().deploy(dir, { name: "launch-abc123", projectId: "prj_gone" });
		expect(result.url).toBe("https://launch-abc123.vercel.app");
	});

	test("cancelling stops the build on Vercel", async () => {
		fake.config.buildPolls = 1000;
		const controller = new AbortController();
		const deploy = provider().deploy(dir, {
			name: "launch-abc123",
			signal: controller.signal,
			onProgress: (e) => {
				if (e.phase === "building") controller.abort();
			},
		});
		expect((await failure(deploy)).code).toBe("canceled");
		expect(fake.deployments[0]?.state).toBe("CANCELED");
		expect(fake.requests).toContain(`PATCH /v12/deployments/${fake.deployments[0]?.id}/cancel`);
	});

	test("firstBuildError finds the first error and the lines after it", () => {
		expect(firstBuildError(["Installing", "ok"])).toBeNull();
		expect(firstBuildError(["a", "Error: boom", "at x"])).toBe("Error: boom\nat x");
	});
});
