import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DevServer } from "@design-studio/workspace";
import { createCodeProjects } from "../src/index.ts";

const FAKE_DEV = path.join(import.meta.dir, "fixtures", "fake-dev.ts");
const FAKE_INSTALL = path.join(import.meta.dir, "fixtures", "fake-install.ts");

const code = createCodeProjects({
	portRange: [4640, 4659],
	installCommand: [process.execPath, FAKE_INSTALL],
	devCommand: (port) => [process.execPath, FAKE_DEV, String(port)],
});

function listening(port: number): Promise<boolean> {
	const { promise, resolve } = Promise.withResolvers<boolean>();
	const socket = connect({ host: "127.0.0.1", port });
	socket.once("connect", () => {
		socket.destroy();
		resolve(true);
	});
	socket.once("error", () => resolve(false));
	return promise;
}

/** The project's dev-server state once `check` holds (the test's own timeout bounds the wait). */
function reached(dir: string, check: (s: DevServer) => boolean): Promise<DevServer> {
	const current = code.dev.status(dir);
	if (check(current)) return Promise.resolve(current);
	const { promise, resolve } = Promise.withResolvers<DevServer>();
	const unsubscribe = code.dev.subscribe(dir, (s) => {
		if (!check(s)) return;
		unsubscribe();
		resolve(s);
	});
	return promise;
}

describe("dev servers", () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-dev-"));
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
	});
	afterEach(async () => {
		await code.dev.stopAll();
		await rm(dir, { recursive: true, force: true });
	});
	afterAll(() => code.dev.stopAll());

	test("installs, starts, runs and stops the whole process tree", async () => {
		const states: DevServer["state"][] = [];
		const unsubscribe = code.dev.subscribe(dir, (s) => {
			if (states.at(-1) !== s.state) states.push(s.state);
		});
		expect(code.dev.status(dir)).toEqual({ state: "stopped", url: null, error: null, log: [] });

		const [running, same] = await Promise.all([code.dev.start(dir), code.dev.start(dir)]);
		expect(running.state).toBe("running");
		expect(same).toEqual(running);
		expect(states).toEqual(["installing", "starting", "running"]);
		expect(running.log).toContain("installed");
		const url = running.url ?? "";
		expect(url).toMatch(/^http:\/\/127\.0\.0\.1:46[45]\d$/);
		expect(await (await fetch(url)).text()).toBe("hello from the fake dev server");
		expect(await code.dev.ensure(dir)).toBe(url);
		await reached(dir, (s) => s.log.some((l) => l.startsWith("ready on")));

		const stopped = await code.dev.stop(dir);
		expect(stopped).toMatchObject({ state: "stopped", url: null, error: null });
		expect(states.at(-1)).toBe("stopped");
		// The serving grandchild died with its parent: nothing answers on the port any more.
		expect(await listening(Number(new URL(url).port))).toBe(false);
		unsubscribe();

		// Dependencies are installed once, and again only when package.json changes.
		const again = await code.dev.start(dir);
		expect(again.state).toBe("running");
		expect(again.log).not.toContain("installed");
		await code.dev.stop(dir);
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site", dependencies: { a: "1" } }));
		expect((await code.dev.start(dir)).log).toContain("installed");
	});

	test("a server that exits at start fails with its last error line", async () => {
		await writeFile(path.join(dir, "fake-mode"), "crash");
		const failed = await code.dev.start(dir);
		expect(failed.state).toBe("failed");
		expect(failed.url).toBeNull();
		expect(failed.error).toContain("Error: Cannot find module 'next'");
		expect(code.dev.ensure(dir)).rejects.toThrow("Cannot find module 'next'");
	});

	test("a running server that crashes becomes failed", async () => {
		await writeFile(path.join(dir, "fake-mode"), "crash-later");
		const running = await code.dev.start(dir);
		expect(running.state).toBe("running");
		await reached(dir, (s) => s.state === "failed");
		expect(code.dev.status(dir)).toMatchObject({ state: "failed", url: null });
		expect(code.dev.status(dir).error).toContain("the compiler crashed");
	});

	test("a failed install fails the start", async () => {
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site", failInstall: true }));
		const failed = await code.dev.start(dir);
		expect(failed.state).toBe("failed");
		expect(failed.error).toContain("Installing dependencies failed: error: no version matching");
	});

	test("stop during startup wins", async () => {
		const starting = code.dev.start(dir);
		await reached(dir, (s) => s.state !== "stopped");
		await code.dev.stop(dir);
		expect((await starting).state).toBe("stopped");
		expect(code.dev.status(dir).state).toBe("stopped");
	});
});
