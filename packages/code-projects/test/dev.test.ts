import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DevServer } from "@design-studio/workspace";
import { createDevRunner, type DevChange, MAX_LOG_EVENT_LINES } from "../src/dev.ts";
import { CodeProjectError, createCodeProjects } from "../src/index.ts";

const FAKE_DEV = path.join(import.meta.dir, "fixtures", "fake-dev.ts");
const FAKE_INSTALL = path.join(import.meta.dir, "fixtures", "fake-install.ts");
const FAKE_ADD = path.join(import.meta.dir, "fixtures", "fake-add.ts");
const addCommand = (packages: string[], dev: boolean) => [process.execPath, FAKE_ADD, ...(dev ? ["--dev"] : []), ...packages];

const code = createCodeProjects({
	portRange: [4640, 4659],
	installCommand: [process.execPath, FAKE_INSTALL],
	devCommand: (port) => [process.execPath, FAKE_DEV, String(port)],
	addCommand,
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
		// The serving grandchild died with its parent: nothing answers on the port any more. It exits a moment after the
		// parent (it gets the signal through the process group), so give it up to 3 s.
		const port = Number(new URL(url).port);
		let open = await listening(port);
		for (let waited = 0; open && waited < 3000; waited += 100) {
			await Bun.sleep(100);
			open = await listening(port);
		}
		expect(open).toBe(false);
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

describe("adding packages", () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-add-"));
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
	});
	afterEach(async () => {
		await code.dev.stopAll();
		await rm(dir, { recursive: true, force: true });
	});

	test("adds them while installing, restarts a running server, and the next start doesn't install again", async () => {
		await code.dev.start(dir);
		const states: DevServer["state"][] = [];
		const unsubscribe = code.dev.subscribe(dir, (s) => {
			if (states.at(-1) !== s.state) states.push(s.state);
		});
		const versions = await code.addPackages(dir, ["motion", "@react-three/fiber@^9.1"]);
		unsubscribe();
		expect(versions).toEqual({ motion: "^1.0.0", "@react-three/fiber": "^9.1" });
		expect(states).toEqual(["installing", "starting", "running"]);
		const running = code.dev.status(dir);
		expect(await (await fetch(running.url ?? "")).text()).toBe("hello from the fake dev server");

		await code.dev.stop(dir);
		expect((await code.dev.start(dir)).log).not.toContain("installed");
	});

	test("leaves a stopped server stopped, adds dev dependencies, and a start meanwhile waits for the add", async () => {
		expect(await code.addPackages(dir, ["typescript@5"], { dev: true })).toEqual({ typescript: "5" });
		expect(code.dev.status(dir)).toMatchObject({ state: "stopped", error: null });
		expect(code.dev.status(dir).log).toContain("added typescript@5");
		expect(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")).devDependencies).toEqual({ typescript: "5" });

		const adding = code.addPackages(dir, ["gsap"]);
		const started = code.dev.start(dir);
		await adding;
		expect((await started).state).toBe("running");
	});

	test("a failed add rejects with its error and restarts the server that was running", async () => {
		await code.dev.start(dir);
		await expect(code.addPackages(dir, ["fail-me"])).rejects.toThrow(
			"Adding fail-me failed: error: GET https://registry.npmjs.org/fail-me - 404",
		);
		expect(code.dev.status(dir).state).toBe("running");
	});

	test("refuses anything but up to 8 registry packages, without running a command", async () => {
		for (const bad of [[], ["https://evil.example/x.tgz"], ["file:../x"], ["git+ssh://x"], ["-g"], ["a b"], ["Motion"], ["x@a:b"]]) {
			await expect(code.addPackages(dir, bad)).rejects.toBeInstanceOf(CodeProjectError);
		}
		await expect(
			code.addPackages(
				dir,
				Array.from({ length: 9 }, (_, i) => `p${i}`),
			),
		).rejects.toThrow("at most 8");
		expect(code.dev.status(dir).log).toEqual([]);
	});
});

describe("dev server events", () => {
	const runner = createDevRunner({
		portRange: [4660, 4679],
		installCommand: [process.execPath, FAKE_INSTALL],
		devCommand: (port) => [process.execPath, FAKE_DEV, String(port)],
		addCommand,
		compileHintMs: 300,
		settledGraceMs: 0,
	});
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-dev-events-"));
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
	});
	afterEach(async () => {
		await runner.stopAll();
		await rm(dir, { recursive: true, force: true });
	});

	/** Every change heard so far; `until` waits for the first one after the last match that satisfies `check`. */
	function listen() {
		const heard: DevChange[] = [];
		let from = 0;
		let wake: (() => void) | null = null;
		const off = runner.events(dir, (change) => {
			heard.push(change);
			wake?.();
		});
		return {
			heard,
			off,
			async until(check: (change: DevChange) => boolean): Promise<DevChange> {
				for (;;) {
					const at = heard.findIndex((c, i) => i >= from && check(c));
					if (at >= 0) {
						from = at + 1;
						return heard[at] as DevChange;
					}
					const { promise, resolve } = Promise.withResolvers<void>();
					wake = resolve;
					await promise;
				}
			},
		};
	}

	const print = async (url: string, lines: string[]) => {
		await (await fetch(`${url}/print`, { method: "POST", body: lines.join("\n") })).text();
	};
	const compileState = (state: string) => (c: DevChange) => c.kind === "compile" && c.state === state;

	test("state changes at once, output in batches, the compiler from the output", async () => {
		const events = listen();
		const url = await runner.ensure(dir);
		const states = events.heard.flatMap((c) => (c.kind === "dev" ? [c.state] : []));
		expect(states).toEqual(["installing", "starting", "running"]);
		const running = events.heard.find((c) => c.kind === "dev" && c.state === "running");
		expect(running).toEqual({ kind: "dev", state: "running", url, error: null });
		// The install's output was sent before the server's state moved on.
		const installed = events.heard.findIndex((c) => c.kind === "log" && c.lines.includes("installed"));
		expect(installed).toBeGreaterThanOrEqual(0);
		expect(installed).toBeLessThan(events.heard.findIndex((c) => c.kind === "dev" && c.state === "starting"));

		await print(url, ["⨯ ./app/page.tsx:3:5", "Error: Unexpected token", "> 3 |   <p>"]);
		const error = await events.until(compileState("error"));
		expect(error).toEqual({ kind: "compile", state: "error", message: "Unexpected token", file: "app/page.tsx", line: 3 });
		expect(runner.compile(dir)).toEqual({ state: "error", message: "Unexpected token", file: "app/page.tsx", line: 3 });
		// The lines that explain it came first.
		const errorAt = events.heard.indexOf(error);
		expect(events.heard.slice(0, errorAt).some((c) => c.kind === "log" && c.lines.includes("Error: Unexpected token"))).toBe(true);

		// A source change shows the rebuild until the server reports it.
		runner.sourceChanged(dir);
		await events.until(compileState("compiling"));
		await print(url, ["✓ Compiled in 12ms"]);
		await events.until(compileState("ok"));

		// When the server reports nothing, the state goes back to what it last reported.
		await print(url, ["⨯ Error: boom"]);
		await events.until(compileState("error"));
		runner.sourceChanged(dir);
		await events.until(compileState("compiling"));
		expect(await events.until((c) => c.kind === "compile")).toMatchObject({ state: "error", message: "boom" });

		// Output comes in batches of at most 50 lines, in order.
		const lines = Array.from({ length: 120 }, (_, i) => `line ${i}`);
		await print(url, lines);
		await events.until((c) => c.kind === "log" && c.lines.includes("line 119"));
		const logged = events.heard.flatMap((c) => (c.kind === "log" ? c.lines : [])).filter((l) => l.startsWith("line "));
		expect(logged).toEqual(lines);
		expect(Math.max(...events.heard.map((c) => (c.kind === "log" ? c.lines.length : 0)))).toBeLessThanOrEqual(MAX_LOG_EVENT_LINES);

		await runner.stop(dir);
		expect(await events.until((c) => c.kind === "dev")).toEqual({ kind: "dev", state: "stopped", url: null, error: null });
		// Stopping forgets the compiler's error.
		expect(await events.until((c) => c.kind === "compile")).toMatchObject({ state: "ok", message: null });
		events.off();
	});
});

describe("dev server ports and idle servers", () => {
	let dir: string;
	const runners: ReturnType<typeof createDevRunner>[] = [];
	const runner = (idleStopMs = 0) => {
		const created = createDevRunner({
			portRange: [4680, 4699],
			installCommand: [process.execPath, FAKE_INSTALL],
			devCommand: (port) => [process.execPath, FAKE_DEV, String(port)],
			addCommand,
			idleStopMs,
		});
		runners.push(created);
		return created;
	};
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-dev-ports-"));
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
	});
	afterEach(async () => {
		await Promise.all(runners.splice(0).map((r) => r.stopAll()));
		await rm(dir, { recursive: true, force: true });
	});

	test("a port taken when the server binds it is skipped: the start goes on with the next one", async () => {
		await writeFile(path.join(dir, "fake-mode"), "taken-once");
		const dev = runner();
		const running = await dev.start(dir);
		expect(running.state).toBe("running");
		const taken = Number(await readFile(path.join(dir, "taken"), "utf8"));
		expect(Number(new URL(running.url ?? "").port)).not.toBe(taken);
		expect(running.log).toContain(`Port ${taken} is taken; trying another one.`);
	});

	test("a server left running by an earlier local server is stopped before the project starts again", async () => {
		const before = await runner().start(dir);
		const oldUrl = before.url ?? "";
		// A new local server (the old one crashed and left its dev server behind) starts the same project.
		const after = await runner().start(dir);
		expect(after.state).toBe("running");
		let open = await listening(Number(new URL(oldUrl).port));
		for (let waited = 0; open && after.url !== oldUrl && waited < 3000; waited += 100) {
			await Bun.sleep(100);
			open = await listening(Number(new URL(oldUrl).port));
		}
		expect(after.url === oldUrl || !open).toBe(true);
	});

	test("a server nobody watches stops when idle; a watched one keeps running", async () => {
		const dev = runner(400);
		expect((await dev.ensure(dir)).startsWith("http://")).toBe(true);
		const off = dev.events(dir, () => {});
		await Bun.sleep(700);
		expect(dev.status(dir).state).toBe("running");
		// The last tab leaves: the idle time starts again from there.
		off();
		await Bun.sleep(900);
		expect(dev.status(dir).state).toBe("stopped");
	});
});
