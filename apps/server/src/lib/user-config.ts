/**
 * The per-user settings of the agent server: the chosen agent and the API keys the user saved in the studio.
 *
 * Stored outside the repo in `~/.vermilion/agent-server.json` (or the file named by VERMILION_CONFIG), owner-only
 * where the OS supports it. Keys are never logged and never sent back to the studio.
 */
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";

export const UserConfig = z.object({
	agent: z.string().min(1).optional(),
	apiKeys: z.object({ anthropic: z.string().trim().min(1).max(512).optional() }).optional(),
});
export type UserConfig = z.infer<typeof UserConfig>;

export interface UserConfigStore {
	/** Where the settings live. */
	readonly file: string;
	/** The saved settings; empty when the file is missing or invalid (a warning says why, without its contents). */
	read(): Promise<UserConfig>;
	/** Replaces the saved settings atomically. */
	write(config: UserConfig): Promise<void>;
}

export function userConfigPath(env: Record<string, string | undefined> = process.env): string {
	return env.VERMILION_CONFIG?.trim() || path.join(homedir(), ".vermilion", "agent-server.json");
}

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIR = 0o700;

export function createUserConfigStore(file: string, warn: (message: string) => void = console.warn): UserConfigStore {
	let writing: Promise<void> = Promise.resolve();

	async function read(): Promise<UserConfig> {
		let text: string;
		try {
			text = await readFile(file, "utf8");
		} catch (err) {
			if (err instanceof Error && "code" in err && err.code === "ENOENT") return {};
			warn(`Could not read the settings in ${file} (${err instanceof Error ? err.message : String(err)}); using defaults.`);
			return {};
		}
		let json: unknown;
		try {
			json = JSON.parse(text);
		} catch {
			warn(`The settings in ${file} are not valid JSON; using defaults.`);
			return {};
		}
		const parsed = UserConfig.safeParse(json);
		if (parsed.success) return parsed.data;
		// Only the paths of the problems: messages could quote a key.
		const where = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(root)"))].join(", ");
		warn(`The settings in ${file} are invalid (${where}); using defaults.`);
		return {};
	}

	async function writeNow(config: UserConfig): Promise<void> {
		const data = `${JSON.stringify(UserConfig.parse(config), null, "\t")}\n`;
		await mkdir(path.dirname(file), { recursive: true, mode: OWNER_ONLY_DIR });
		// Write a sibling temp file and rename it over the old one, so a crash never leaves a half-written file.
		const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
		try {
			await writeFile(temp, data, { mode: OWNER_ONLY_FILE });
			// The mode above only applies to new files and is masked by the umask; make sure (no-op on Windows).
			if (process.platform !== "win32") await chmod(temp, OWNER_ONLY_FILE);
			await rename(temp, file);
		} catch (err) {
			await rm(temp, { force: true }).catch(() => {});
			throw err;
		}
	}

	function write(config: UserConfig): Promise<void> {
		// One write at a time, in order.
		const next = writing.then(() => writeNow(config));
		writing = next.catch(() => {});
		return next;
	}

	return { file, read, write };
}
