/**
 * Dev servers: one per project, each the project's own (`bun x next dev` by default) on a free port of the range.
 *
 * `start` installs dependencies first when `node_modules` is missing or `package.json` changed since the last install
 * (its hash is kept in `.vermilion/dev.json`), then spawns the server and waits until it answers HTTP on `/`. Commands
 * are argument arrays, never shell strings. Stopping kills the whole process tree (`taskkill /T /F` on Windows, the
 * process group elsewhere); a server that exits on its own becomes "failed" with its last error line.
 *
 * `addPackages` runs the add command (`bun add`) with the server stopped, records the new package.json as installed
 * (so the next start doesn't install again) and restarts the server when it was running.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import path from "node:path";
import type { DevServer } from "@design-studio/workspace";
import type { Subprocess } from "bun";
import {
	COMPILE_OK,
	COMPILE_PENDING,
	type CompileStatus,
	type CompileTracker,
	createCompileTracker,
	sameCompileStatus,
} from "./compile.ts";
import { isNotFound } from "./errors.ts";

export const LOG_LINES = 200;
const MAX_LINE = 2000;
const STATE_FILE = path.join(".vermilion", "dev.json");
/** The running dev server's process and port, so a server restarted after a crash can stop the one left behind. */
const SERVER_FILE = path.join(".vermilion", "dev-server.json");
/** Ports tried before a start gives up on "address in use". */
const PORT_ATTEMPTS = 5;
const PORT_TAKEN = /EADDRINUSE|address already in use/i;
const HOST = "127.0.0.1";
const POLL_MS = 300;
/** New log lines and compiler changes go out at most this often. */
const EVENT_FLUSH_MS = 100;
export const MAX_LOG_EVENT_LINES = 50;
/** A source change shows "compiling" until the dev server reports the rebuild, or this long when it reports nothing
 * (the file isn't part of any route it has built). */
const COMPILE_HINT_MS = 5000;
/** A rebuild reported this recently already covers a source change seen just after it. */
const SETTLED_GRACE_MS = 300;

/** What a dev server's listeners hear: its state, its compiler's state, and new lines of its output. */
export type DevChange =
	| { kind: "dev"; state: DevServer["state"]; url: string | null; error: string | null }
	| ({ kind: "compile" } & CompileStatus)
	| { kind: "log"; lines: string[] };

export interface DevRunnerOptions {
	/** Inclusive port range. Default 4500–4599. */
	portRange: [number, number];
	installCommand: string[];
	devCommand: (port: number) => string[];
	/** Adds npm packages (`bun add [--dev] <packages>`); run in the project folder. */
	addCommand: (packages: string[], dev: boolean) => string[];
	/** How long a started server may take to answer on `/`. Default 3 minutes. */
	readyTimeoutMs?: number;
	/** How long a source change shows "compiling" when the server reports nothing. Default 5 s. */
	compileHintMs?: number;
	/** A source change this soon after a reported rebuild is taken as part of it. Default 300 ms. */
	settledGraceMs?: number;
	/**
	 * A server no studio tab watches (`events`) is stopped once nobody used it (`start`, `ensure`) for this long, e.g.
	 * one the agent started to check a project nobody has open. Default 10 minutes; 0 keeps servers running.
	 */
	idleStopMs?: number;
}

export interface DevRunner {
	status(dir: string): DevServer;
	start(dir: string): Promise<DevServer>;
	stop(dir: string): Promise<DevServer>;
	ensure(dir: string): Promise<string>;
	stopAll(): Promise<void>;
	subscribe(dir: string, listener: (s: DevServer) => void): () => void;
	/** The compiler's state, from the server's output. */
	compile(dir: string): CompileStatus;
	/** State changes at once; log lines (≤ MAX_LOG_EVENT_LINES per change) and compiler changes batched. */
	events(dir: string, listener: (change: DevChange) => void): () => void;
	/** A source file of the project changed: its running server is about to rebuild. */
	sourceChanged(dir: string): void;
	/**
	 * Adds npm packages while the state is "installing" (output in the log), then starts the server again when it was
	 * running or starting, or was asked to start meanwhile. Rejects with the add command's last error line.
	 */
	addPackages(dir: string, packages: string[], dev: boolean): Promise<void>;
}

type Proc = Subprocess<"ignore", "pipe", "pipe">;

interface Entry {
	dir: string;
	state: DevServer["state"];
	url: string | null;
	error: string | null;
	log: string[];
	proc: Proc | null;
	/** The running start, shared by concurrent callers. */
	starting: Promise<DevServer> | null;
	/** Bumped by every start and stop; a start whose generation is gone has been superseded and must back off. */
	generation: number;
	listeners: Set<(s: DevServer) => void>;
	compile: CompileTracker;
	events: Set<(change: DevChange) => void>;
	/** Lines not yet sent to `events` listeners. */
	pendingLines: string[];
	/** The compiler state `events` listeners have last heard. */
	sentCompile: CompileStatus;
	flushTimer: Timer | undefined;
	/** While a source change shows "compiling": the state to go back to when the server reports nothing. */
	hint: { before: CompileStatus; timer: Timer } | null;
	/** The packages being added; `restart`: start the server once they are. */
	adding: { restart: boolean; done: Promise<void> } | null;
	/** When the server was last started or asked for (`ensure`); with no tab watching, it stops after the idle time. */
	lastUse: number;
	idleTimer: Timer | undefined;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences is the point
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
const ERROR_LINE = /error|failed|cannot|unable|⨯|✗|ERR!/i;

/** The line that best explains a failure: the last one that looks like an error, else the last one. */
export function lastErrorLine(log: readonly string[]): string {
	for (let i = log.length - 1; i >= 0; i--) if (ERROR_LINE.test(log[i])) return log[i].trim();
	return log.at(-1)?.trim() || "it printed nothing";
}

/** Kills `proc` and everything it started, then waits for it to exit. */
async function killTree(proc: Proc): Promise<void> {
	if (proc.exitCode === null && proc.signalCode === null) {
		if (process.platform === "win32") {
			await Bun.spawn(["taskkill", "/pid", String(proc.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true }).exited;
		} else {
			try {
				process.kill(-proc.pid, "SIGKILL");
			} catch {
				proc.kill("SIGKILL");
			}
		}
	}
	await proc.exited;
}

/** Synchronous variant for `process.on("exit")`, where nothing async runs any more. */
function killTreeSync(proc: Proc): void {
	if (proc.exitCode !== null || proc.signalCode !== null) return;
	if (process.platform === "win32") {
		Bun.spawnSync(["taskkill", "/pid", String(proc.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true });
	} else {
		try {
			process.kill(-proc.pid, "SIGKILL");
		} catch {
			proc.kill("SIGKILL");
		}
	}
}

/** Free when nothing answers on it and it can be bound on the loopback address. */
async function portIsFree(port: number): Promise<boolean> {
	const probe = Promise.withResolvers<boolean>();
	const socket = connect({ host: HOST, port });
	socket.once("connect", () => {
		socket.destroy();
		probe.resolve(true);
	});
	socket.once("error", () => probe.resolve(false));
	if (await probe.promise) return false;
	const bind = Promise.withResolvers<boolean>();
	const server = createServer();
	server.once("error", () => bind.resolve(false));
	server.listen({ host: HOST, port, exclusive: true }, () => server.close(() => bind.resolve(true)));
	return bind.promise;
}

async function readLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void): Promise<void> {
	const decoder = new TextDecoder();
	let rest = "";
	for await (const chunk of stream) {
		const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r\n|\r|\n/);
		rest = lines.pop() ?? "";
		for (const line of lines) onLine(line);
	}
	rest += decoder.decode();
	if (rest) onLine(rest);
}

async function packageHash(dir: string): Promise<string | null> {
	try {
		return createHash("sha256")
			.update(await readFile(path.join(dir, "package.json")))
			.digest("hex");
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
}

async function installedHash(dir: string): Promise<string | null> {
	try {
		const saved: unknown = JSON.parse(await readFile(path.join(dir, STATE_FILE), "utf8"));
		if (typeof saved === "object" && saved !== null && "packageJson" in saved && typeof saved.packageJson === "string") {
			return saved.packageJson;
		}
		return null;
	} catch {
		return null;
	}
}

/** Records the package.json the project's dependencies were installed for. */
async function markInstalled(dir: string, hash: string): Promise<void> {
	await mkdir(path.join(dir, ".vermilion"), { recursive: true });
	await writeFile(path.join(dir, STATE_FILE), `${JSON.stringify({ packageJson: hash }, null, "\t")}\n`);
}

async function hasNodeModules(dir: string): Promise<boolean> {
	try {
		return (await stat(path.join(dir, "node_modules"))).isDirectory();
	} catch (err) {
		if (isNotFound(err)) return false;
		throw err;
	}
}

/** The server's environment without NODE_ENV (a dev server must not run as production), quiet and colourless. */
function childEnv(port: number | null): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== "NODE_ENV" && k !== "PORT") env[k] = v;
	Object.assign(env, { NEXT_TELEMETRY_DISABLED: "1", FORCE_COLOR: "0", NO_COLOR: "1", BROWSER: "none" });
	if (port !== null) env.PORT = String(port);
	return env;
}

async function writeServerFile(dir: string, server: { pid: number; port: number }): Promise<void> {
	await mkdir(path.join(dir, ".vermilion"), { recursive: true });
	await writeFile(path.join(dir, SERVER_FILE), `${JSON.stringify(server)}\n`);
}

async function removeServerFile(dir: string): Promise<void> {
	await rm(path.join(dir, SERVER_FILE), { force: true }).catch(() => {});
}

/**
 * Stops a dev server of this project left running by an earlier run of the local server (it crashed or was killed):
 * its recorded process, when its port still answers HTTP (so a reused process id is never touched).
 */
async function killLeftover(dir: string): Promise<void> {
	let saved: unknown;
	try {
		saved = JSON.parse(await readFile(path.join(dir, SERVER_FILE), "utf8"));
	} catch {
		return;
	}
	await removeServerFile(dir);
	if (typeof saved !== "object" || saved === null || !("pid" in saved) || !("port" in saved)) return;
	const { pid, port } = saved;
	if (typeof pid !== "number" || typeof port !== "number") return;
	try {
		const res = await fetch(`http://${HOST}:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(2000) });
		await res.body?.cancel();
	} catch {
		return;
	}
	if (process.platform === "win32") {
		await Bun.spawn(["taskkill", "/pid", String(pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true }).exited;
		return;
	}
	try {
		process.kill(-pid, "SIGKILL");
	} catch {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Already gone.
		}
	}
}

export function createDevRunner(options: DevRunnerOptions): DevRunner {
	const [firstPort, lastPort] = options.portRange;
	const readyTimeoutMs = options.readyTimeoutMs ?? 180_000;
	const idleStopMs = options.idleStopMs ?? 600_000;
	const entries = new Map<string, Entry>();

	const keyOf = (dir: string) => {
		const resolved = path.resolve(dir);
		return process.platform === "win32" ? resolved.toLowerCase() : resolved;
	};

	function entry(dir: string): Entry {
		const key = keyOf(dir);
		let found = entries.get(key);
		if (!found) {
			found = {
				dir: path.resolve(dir),
				state: "stopped",
				url: null,
				error: null,
				log: [],
				proc: null,
				starting: null,
				generation: 0,
				listeners: new Set(),
				compile: createCompileTracker(path.resolve(dir)),
				events: new Set(),
				pendingLines: [],
				sentCompile: COMPILE_OK,
				flushTimer: undefined,
				hint: null,
				adding: null,
				lastUse: 0,
				idleTimer: undefined,
			};
			entries.set(key, found);
		}
		return found;
	}

	const snapshot = (e: Entry): DevServer => ({ state: e.state, url: e.url, error: e.error, log: [...e.log] });

	function notify(e: Entry): void {
		if (!e.listeners.size) return;
		const s = snapshot(e);
		for (const listener of e.listeners) listener(s);
	}

	function emit(e: Entry, change: DevChange): void {
		for (const listener of e.events) listener(change);
	}

	/** Sends the pending log lines, then the compiler's state if it changed. */
	function flush(e: Entry): void {
		clearTimeout(e.flushTimer);
		e.flushTimer = undefined;
		while (e.pendingLines.length) emit(e, { kind: "log", lines: e.pendingLines.splice(0, MAX_LOG_EVENT_LINES) });
		const compile = e.compile.current();
		if (sameCompileStatus(compile, e.sentCompile)) return;
		e.sentCompile = compile;
		emit(e, { kind: "compile", ...compile });
	}

	function scheduleFlush(e: Entry): void {
		if (e.events.size) e.flushTimer ??= setTimeout(() => flush(e), EVENT_FLUSH_MS);
	}

	function endHint(e: Entry): void {
		if (!e.hint) return;
		clearTimeout(e.hint.timer);
		e.hint = null;
	}

	function setCompile(e: Entry, status: CompileStatus): void {
		endHint(e);
		e.compile.set(status);
		scheduleFlush(e);
	}

	function set(e: Entry, change: Partial<Pick<Entry, "state" | "url" | "error">>): DevServer {
		const moved =
			(change.state !== undefined && change.state !== e.state) ||
			(change.url !== undefined && change.url !== e.url) ||
			(change.error !== undefined && change.error !== e.error);
		Object.assign(e, change);
		notify(e);
		if (moved && e.events.size) {
			// Lines printed before the change are sent first, so the log reads in order.
			flush(e);
			emit(e, { kind: "dev", state: e.state, url: e.url, error: e.error });
		}
		return snapshot(e);
	}

	/** `fromServer`: a line of the dev server itself (not of the install), which tells the compiler's state. */
	function addLine(e: Entry, raw: string, fromServer: boolean): void {
		const line = raw.replace(ANSI, "").trimEnd().slice(0, MAX_LINE);
		if (!line) return;
		e.log.push(line);
		if (e.log.length > LOG_LINES) e.log.splice(0, e.log.length - LOG_LINES);
		notify(e);
		if (fromServer && e.compile.feed(line)) endHint(e);
		if (!e.events.size) return;
		e.pendingLines.push(line);
		if (e.pendingLines.length > LOG_LINES) e.pendingLines.splice(0, e.pendingLines.length - LOG_LINES);
		scheduleFlush(e);
	}

	function sourceChanged(dir: string): void {
		const e = entries.get(keyOf(dir));
		if (e?.state !== "running" || Date.now() - e.compile.settledAt() < (options.settledGraceMs ?? SETTLED_GRACE_MS)) return;
		const before = e.hint?.before ?? e.compile.current();
		if (!e.hint && before.state === "compiling") return;
		endHint(e);
		e.compile.set(COMPILE_PENDING);
		// The server reports nothing for a file no built route uses: go back to what it last reported.
		e.hint = {
			before,
			timer: setTimeout(() => {
				if (e.compile.current().state === "compiling") setCompile(e, before);
				else endHint(e);
			}, options.compileHintMs ?? COMPILE_HINT_MS),
		};
		scheduleFlush(e);
	}

	// Children die with the server: `process.on("exit")` only runs synchronous code, so the hook kills them directly.
	let exitHook: (() => void) | null = null;
	function trackExit(): void {
		const live = [...entries.values()].some((e) => e.proc);
		if (live && !exitHook) {
			exitHook = () => {
				for (const e of entries.values()) if (e.proc) killTreeSync(e.proc);
			};
			process.on("exit", exitHook);
		} else if (!live && exitHook) {
			process.off("exit", exitHook);
			exitHook = null;
		}
	}

	function spawn(e: Entry, cmd: string[], port: number | null): Proc {
		const proc = Bun.spawn(cmd, {
			cwd: e.dir,
			env: childEnv(port),
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
			detached: process.platform !== "win32",
		});
		e.proc = proc;
		trackExit();
		const onLine = (line: string) => {
			if (e.proc === proc) addLine(e, line, port !== null);
		};
		void readLines(proc.stdout, onLine).catch(() => {});
		void readLines(proc.stderr, onLine).catch(() => {});
		return proc;
	}

	/** A free port of the range, other than `skip`. */
	async function freePort(skip: ReadonlySet<number>): Promise<number | null> {
		const taken = new Set([...skip, ...[...entries.values()].flatMap((e) => (e.url && e.proc ? [Number(new URL(e.url).port)] : []))]);
		for (let port = firstPort; port <= lastPort; port++) if (!taken.has(port) && (await portIsFree(port))) return port;
		return null;
	}

	/** Whether the server answers HTTP on `/`: any status counts (a page with an error still means it is up). */
	async function answers(url: string): Promise<boolean> {
		try {
			const res = await fetch(`${url}/`, { redirect: "manual", signal: AbortSignal.timeout(readyTimeoutMs) });
			await res.body?.cancel();
			return true;
		} catch {
			return false;
		}
	}

	async function run(e: Entry): Promise<DevServer> {
		const generation = ++e.generation;
		const stale = () => e.generation !== generation;
		e.log = [];
		setCompile(e, COMPILE_OK);
		const fail = (error: string) => (stale() ? snapshot(e) : set(e, { state: "failed", url: null, error }));

		const hash = await packageHash(e.dir).catch(() => null);
		if (stale()) return snapshot(e);
		if (hash === null) return fail("The project has no package.json.");
		if (!(await hasNodeModules(e.dir)) || (await installedHash(e.dir)) !== hash) {
			if (stale()) return snapshot(e);
			set(e, { state: "installing", url: null, error: null });
			addLine(e, `$ ${options.installCommand.join(" ")}`, false);
			const install = spawn(e, options.installCommand, null);
			const code = await install.exited;
			if (e.proc === install) e.proc = null;
			trackExit();
			if (stale()) return snapshot(e);
			if (code !== 0) return fail(`Installing dependencies failed: ${lastErrorLine(e.log)}`);
			await markInstalled(e.dir, hash);
		}

		if (stale()) return snapshot(e);
		set(e, { state: "starting", url: null, error: null });
		await killLeftover(e.dir);
		// A port can be taken between the check and `next dev` binding it (or by a server the check can't see): the
		// next free port is tried, and the user only sees the preview start.
		const tried = new Set<number>();
		for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
			if (stale()) return snapshot(e);
			const port = await freePort(tried);
			if (stale()) return snapshot(e);
			if (port === null) return fail(`No free port between ${firstPort} and ${lastPort}.`);
			tried.add(port);
			const outcome = await serve(e, port, stale);
			if (outcome === "port_taken") {
				addLine(e, `Port ${port} is taken; trying another one.`, false);
				continue;
			}
			return outcome;
		}
		return fail(`The dev server couldn't find a free port (tried ${[...tried].join(", ")}).`);
	}

	/** Runs `next dev` on `port` until it answers: the server's state, or "port_taken" when it exited on EADDRINUSE. */
	async function serve(e: Entry, port: number, stale: () => boolean): Promise<DevServer | "port_taken"> {
		const cmd = options.devCommand(port);
		addLine(e, `$ ${cmd.join(" ")}`, false);
		const proc = spawn(e, cmd, port);
		await writeServerFile(e.dir, { pid: proc.pid, port }).catch(() => {});
		const url = `http://${HOST}:${port}`;
		const fail = (error: string) => (stale() ? snapshot(e) : set(e, { state: "failed", url: null, error }));
		let ready = false;
		const exited = proc.exited.then((code) => {
			if (e.proc !== proc) return code;
			e.proc = null;
			trackExit();
			void removeServerFile(e.dir);
			// Exits during the start are handled below (a taken port is retried).
			if (ready && !stale()) set(e, { state: "failed", url: null, error: `The dev server exited (code ${code}): ${lastErrorLine(e.log)}` });
			return code;
		});

		const deadline = Date.now() + readyTimeoutMs;
		while (!stale() && e.proc === proc) {
			if (await answers(url)) {
				if (stale() || e.proc !== proc) break;
				ready = true;
				used(e);
				return set(e, { state: "running", url, error: null });
			}
			if (Date.now() > deadline) {
				await killTree(proc);
				return fail(`The dev server didn't answer within ${Math.round(readyTimeoutMs / 1000)} s: ${lastErrorLine(e.log)}`);
			}
			await Bun.sleep(POLL_MS);
		}
		if (stale() || proc.exitCode === null) return snapshot(e);
		const code = await exited;
		if (e.log.slice(-40).some((line) => PORT_TAKEN.test(line))) return "port_taken";
		return fail(`The dev server exited (code ${code}): ${lastErrorLine(e.log)}`);
	}

	/**
	 * The server was started or asked for (or its last watching tab left): unless a tab watches it again, it stops after
	 * `idleStopMs` without use.
	 */
	function used(e: Entry): void {
		e.lastUse = Date.now();
		clearTimeout(e.idleTimer);
		if (idleStopMs <= 0) return;
		e.idleTimer = setTimeout(() => {
			e.idleTimer = undefined;
			const idle = e.state === "running" || e.state === "failed";
			if (!e.events.size && !e.adding && idle && Date.now() - e.lastUse >= idleStopMs) void stop(e.dir);
		}, idleStopMs);
		e.idleTimer.unref?.();
	}

	async function stop(dir: string): Promise<DevServer> {
		const e = entry(dir);
		// Stopped from here on: a start in flight sees its generation gone and resolves with this state.
		e.generation++;
		set(e, { state: "stopped", url: null, error: null });
		setCompile(e, COMPILE_OK);
		const proc = e.proc;
		if (proc) {
			await killTree(proc);
			if (e.proc === proc) e.proc = null;
			trackExit();
		}
		clearTimeout(e.idleTimer);
		await removeServerFile(e.dir);
		return snapshot(e);
	}

	function start(dir: string): Promise<DevServer> {
		const e = entry(dir);
		used(e);
		if (e.state === "running") return Promise.resolve(snapshot(e));
		// Packages are being added: the add starts the server once they are (its promise is `starting`).
		if (e.adding) e.adding.restart = true;
		if (!e.starting) {
			const starting = run(e)
				.catch((err: unknown) => set(e, { state: "failed", url: null, error: err instanceof Error ? err.message : String(err) }))
				.finally(() => {
					if (e.starting === starting) e.starting = null;
				});
			e.starting = starting;
		}
		return e.starting;
	}

	/** The add command's error, or null once the packages are added and package.json is recorded as installed. */
	async function runAdd(e: Entry, packages: string[], dev: boolean, stale: () => boolean): Promise<string | null> {
		const before = e.proc;
		if (before) {
			await killTree(before);
			if (e.proc === before) e.proc = null;
			trackExit();
		}
		if (stale()) return null;
		set(e, { state: "installing", url: null, error: null });
		setCompile(e, COMPILE_OK);
		const cmd = options.addCommand(packages, dev);
		addLine(e, `$ ${cmd.join(" ")}`, false);
		const proc = spawn(e, cmd, null);
		const code = await proc.exited;
		if (e.proc === proc) e.proc = null;
		trackExit();
		if (stale()) return null;
		if (code !== 0) return `Adding ${packages.join(", ")} failed: ${lastErrorLine(e.log)}`;
		const hash = await packageHash(e.dir);
		if (hash !== null) await markInstalled(e.dir, hash);
		return null;
	}

	async function addPackages(dir: string, packages: string[], dev: boolean): Promise<void> {
		const e = entry(dir);
		while (e.adding) await e.adding.done;
		// Supersedes a start in flight (it backs off); a stop from here on interrupts the add.
		const generation = ++e.generation;
		const stale = () => e.generation !== generation;
		const job = { restart: e.state === "running" || e.starting !== null, done: Promise.resolve() };
		e.adding = job;
		const work = (async () => {
			const error = await runAdd(e, packages, dev, stale);
			if (stale()) throw new Error(`Adding ${packages.join(", ")} was interrupted: the dev server was stopped.`);
			if (job.restart) await run(e);
			else set(e, { state: "stopped", url: null, error: null });
			if (error) throw new Error(error);
		})();
		job.done = work.then(
			() => {},
			() => {},
		);
		// Starts asked for meanwhile wait for the add and the restart.
		const starting = job.done.then(() => snapshot(e));
		e.starting = starting;
		try {
			await work;
		} finally {
			if (e.adding === job) e.adding = null;
			if (e.starting === starting) e.starting = null;
		}
	}

	return {
		status: (dir) => snapshot(entry(dir)),
		start,
		stop,
		async ensure(dir) {
			const s = await start(dir);
			if (s.state === "running" && s.url) return s.url;
			throw new Error(s.state === "failed" ? `The dev server failed: ${s.error}` : "The dev server was stopped before it was ready.");
		},
		async stopAll() {
			await Promise.all([...entries.values()].filter((e) => e.proc || e.starting).map((e) => stop(e.dir)));
		},
		subscribe(dir, listener) {
			const e = entry(dir);
			e.listeners.add(listener);
			return () => e.listeners.delete(listener);
		},
		compile: (dir) => entry(dir).compile.current(),
		events(dir, listener) {
			const e = entry(dir);
			if (!e.events.size) {
				// A first listener starts from the current state (see `compile`), not from what earlier ones heard.
				e.pendingLines = [];
				e.sentCompile = e.compile.current();
			}
			e.events.add(listener);
			return () => {
				e.events.delete(listener);
				if (e.events.size) return;
				used(e);
				clearTimeout(e.flushTimer);
				e.flushTimer = undefined;
				e.pendingLines = [];
			};
		},
		sourceChanged,
		addPackages,
	};
}
