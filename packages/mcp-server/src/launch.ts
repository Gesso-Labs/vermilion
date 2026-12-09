/**
 * Starting Vermilion from a local checkout (VERMILION_DIR) when the bridge can't reach it: `bun run dev` in the
 * checkout, detached so it outlives the bridge, its output in a log file under the OS temp folder.
 *
 * Bun is started by its executable's path, never through a shell: on Windows a detached `cmd /c bun` (npm's bun.cmd
 * shim) loses its output, and a shell would concatenate arguments unescaped.
 */
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

/** How the bridge starts Vermilion. */
export interface DevCommand {
	command: string;
	args: string[];
	cwd: string;
	/** Where its output goes. */
	log: string;
}

/** Starts the command detached; throws when it can't be started at all. */
export type Spawner = (command: DevCommand) => void;

/** What happened when the bridge found Vermilion not running. */
export type Launch =
	| { state: "unset" }
	| { state: "invalid"; dir: string; reason: string }
	| { state: "starting"; dir: string; log: string }
	| { state: "failed"; dir: string; error: string };

/** Where the bridge looks for Bun: under Bun, its own executable; under Node, PATH and Bun's install folder. */
export interface Runtime {
	bun: boolean;
	execPath: string;
	platform: NodeJS.Platform;
	/** The PATH environment variable. */
	path: string;
	home: string;
}

const currentRuntime: Runtime = {
	bun: process.versions.bun !== undefined,
	execPath: process.execPath,
	platform: process.platform,
	path: process.env.PATH ?? "",
	home: homedir(),
};

export const DEV_LOG = path.join(tmpdir(), "vermilion-dev.log");

/** Why `dir` isn't a Vermilion checkout, or null when it is one (a workspaces package.json and apps/server). */
export function checkoutProblem(dir: string): string | null {
	const manifest = path.join(dir, "package.json");
	if (!existsSync(manifest)) return "it has no package.json";
	let manifestJson: unknown;
	try {
		manifestJson = JSON.parse(readFileSync(manifest, "utf8"));
	} catch {
		return "its package.json can't be read";
	}
	const isWorkspaceRoot =
		typeof manifestJson === "object" && manifestJson !== null && "workspaces" in manifestJson && Array.isArray(manifestJson.workspaces);
	if (!isWorkspaceRoot) return "its package.json has no workspaces";
	if (!existsSync(path.join(dir, "apps", "server"))) return "it has no apps/server folder";
	return null;
}

/**
 * Bun's executable: on PATH (also inside an npm global install, whose PATH entry is a bun.cmd shim on Windows), else
 * where Bun's installer puts it (~/.bun/bin), which MCP clients' environments often leave off PATH. Null without Bun.
 */
export function findBun(runtime: Runtime = currentRuntime): string | null {
	if (runtime.bun) return runtime.execPath;
	const exe = runtime.platform === "win32" ? "bun.exe" : "bun";
	const dirs = [...runtime.path.split(runtime.platform === "win32" ? ";" : ":"), path.join(runtime.home, ".bun", "bin")];
	for (const dir of dirs.filter(Boolean)) {
		for (const candidate of [path.join(dir, exe), path.join(dir, "node_modules", "bun", "bin", exe)]) {
			if (existsSync(candidate)) return candidate;
		}
	}
	return null;
}

/** `bun run dev` in the checkout. */
export function devCommand(dir: string, bun: string, log = DEV_LOG): DevCommand {
	return { command: bun, args: ["run", "dev"], cwd: dir, log };
}

/** Starts the command detached from the bridge (no console window on Windows), output appended to its log file. */
export const spawnDetached: Spawner = ({ command, args, cwd, log }) => {
	const out = openSync(log, "a");
	try {
		const child = spawn(command, args, { cwd, detached: true, windowsHide: true, stdio: ["ignore", out, out] });
		child.on("error", (err) => process.stderr.write(`[vermilion-mcp] Couldn't start Vermilion: ${err.message}\n`));
		child.unref();
	} finally {
		closeSync(out);
	}
};

/** Starts Vermilion from VERMILION_DIR when that is a checkout. */
export function launchVermilion(dir: string | undefined, start: Spawner = spawnDetached, runtime: Runtime = currentRuntime): Launch {
	const target = dir?.trim();
	if (!target) return { state: "unset" };
	const resolved = path.resolve(target);
	const reason = checkoutProblem(resolved);
	if (reason) return { state: "invalid", dir: resolved, reason };
	const bun = findBun(runtime);
	if (!bun) return { state: "failed", dir: resolved, error: "Bun isn't installed, or isn't on PATH (https://bun.sh)." };
	const command = devCommand(resolved, bun);
	try {
		start(command);
		return { state: "starting", dir: resolved, log: command.log };
	} catch (err) {
		return { state: "failed", dir: resolved, error: err instanceof Error ? err.message : String(err) };
	}
}
