import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { createUserConfigStore, userConfigPath } from "../src/lib/user-config.ts";

describe("user config store", () => {
	let dir: string;
	let file: string;
	const warnings: string[] = [];
	const warn = (message: string) => warnings.push(message);

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-config-"));
		file = userConfigPath({ VERMILION_CONFIG: path.join(dir, "nested", "agent-server.json") });
		warnings.length = 0;
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("lives in ~/.vermilion unless VERMILION_CONFIG names another file", () => {
		expect(userConfigPath({})).toBe(path.join(homedir(), ".vermilion", "agent-server.json"));
		expect(userConfigPath({ VERMILION_CONFIG: "  " })).toBe(path.join(homedir(), ".vermilion", "agent-server.json"));
		expect(file).toBe(path.join(dir, "nested", "agent-server.json"));
	});

	test("reads nothing from a missing file", async () => {
		expect(await createUserConfigStore(file, warn).read()).toEqual({});
		expect(warnings).toEqual([]);
	});

	test("writes atomically, creating the folder, and reads back what it wrote", async () => {
		const store = createUserConfigStore(file, warn);
		await store.write({ agent: "claude", apiKeys: { anthropic: "sk-ant-secret" } });
		expect(await store.read()).toEqual({ agent: "claude", apiKeys: { anthropic: "sk-ant-secret" } });
		await store.write({ agent: "omp" });
		expect(await store.read()).toEqual({ agent: "omp" });
		expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ agent: "omp" });
		// No temp files left behind.
		expect(await readdir(path.dirname(file))).toEqual(["agent-server.json"]);
	});

	test("keeps writes in order", async () => {
		const store = createUserConfigStore(file, warn);
		await Promise.all([store.write({ agent: "a" }), store.write({ agent: "b" }), store.write({ agent: "c" })]);
		expect(await store.read()).toEqual({ agent: "c" });
	});

	test.skipIf(process.platform === "win32")("is readable by its owner only", async () => {
		await createUserConfigStore(file, warn).write({ apiKeys: { anthropic: "sk-ant-secret" } });
		expect((await stat(file)).mode & 0o777).toBe(0o600);
		expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
	});

	test("ignores a file that isn't JSON, without quoting it", async () => {
		const store = createUserConfigStore(file, warn);
		await store.write({});
		await writeFile(file, "sk-ant-leaked {");
		expect(await store.read()).toEqual({});
		expect(warnings).toHaveLength(1);
		expect(warnings[0]).toContain("not valid JSON");
		expect(warnings.join()).not.toContain("sk-ant-leaked");
	});

	test("ignores settings of the wrong shape, naming only where they are wrong", async () => {
		const store = createUserConfigStore(file, warn);
		await store.write({});
		for (const bad of [[], { agent: 3 }, { apiKeys: { anthropic: "" } }, { apiKeys: { anthropic: "sk-ant-x".repeat(100) } }]) {
			await writeFile(file, JSON.stringify(bad));
			expect(await store.read()).toEqual({});
		}
		expect(warnings).toHaveLength(4);
		expect(warnings[3]).toContain("apiKeys.anthropic");
		expect(warnings.join()).not.toContain("sk-ant-x");
	});

	test("refuses to write invalid settings", async () => {
		const store = createUserConfigStore(file, warn);
		await expect(store.write({ apiKeys: { anthropic: "k".repeat(600) } })).rejects.toThrow();
		expect(await store.read()).toEqual({});
	});
});
