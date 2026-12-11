/**
 * The per-user settings of the agent server: the chosen agent and the API keys the user saved in the studio, and,
 * in a file of their own next to them, the publishing settings (the Vercel token).
 *
 * Stored outside the repo in `~/.vermilion/agent-server.json` (or the file named by VERMILION_CONFIG) and
 * `publish.json` beside it, owner-only where the OS supports it. Keys and tokens are never logged and never sent back
 * to the studio.
 */
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";

export const UserConfig = z.object({
	agent: z.string().min(1).optional(),
	apiKeys: z.object({ anthropic: z.string().trim().min(1).max(512).optional() }).optional(),
	/** The agent uses the skill library on its own (absent: true). */
	useLibrary: z.boolean().optional(),
});
export type UserConfig = z.infer<typeof UserConfig>;

/** Publishing settings: the Vercel token and who it belongs to (checked with Vercel when it was saved). */
export const PublishConfig = z.object({
	vercel: z
		.object({
			token: z.string().trim().min(1).max(512),
			teamId: z.string().trim().min(1).max(100).optional(),
			user: z.string().max(200),
			team: z.string().max(200).nullable(),
		})
		.optional(),
});
export type PublishConfig = z.infer<typeof PublishConfig>;

/** A settings file of type `T`. */
export interface SettingsStore<T> {
	/** Where the settings live. */
	readonly file: string;
	/** The saved settings; empty when the file is missing or invalid (a warning says why, without its contents). */
	read(): Promise<T>;
	/** Replaces the saved settings atomically. */
	write(config: T): Promise<void>;
}

export type UserConfigStore = SettingsStore<UserConfig>;

export function userConfigPath(env: Record<string, string | undefined> = process.env): string {
	return env.VERMILION_CONFIG?.trim() || path.join(homedir(), ".vermilion", "agent-server.json");
}

/** The publishing settings live beside the agent settings, in a file only the publisher writes. */
export const publishConfigPath = (env: Record<string, string | undefined> = process.env): string =>
	path.join(path.dirname(userConfigPath(env)), "publish.json");

const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIR = 0o700;

export function createUserConfigStore(file: string, warn: (message: string) => void = console.warn): UserConfigStore {
	return createSettingsStore(file, UserConfig, warn);
}

export function createPublishConfigStore(file: string, warn: (message: string) => void = console.warn): SettingsStore<PublishConfig> {
	return createSettingsStore(file, PublishConfig, warn);
}

function createSettingsStore<T extends object>(file: string, schema: z.ZodType<T>, warn: (message: string) => void): SettingsStore<T> {
	let writing: Promise<void> = Promise.resolve();

	// Both schemas have only optional fields: an empty object is their default.
	const empty = () => schema.parse({});

	async function read(): Promise<T> {
		let text: string;
		try {
			text = await readFile(file, "utf8");
		} catch (err) {
			if (err instanceof Error && "code" in err && err.code === "ENOENT") return empty();
			warn(`Could not read the settings in ${file} (${err instanceof Error ? err.message : String(err)}); using defaults.`);
			return empty();
		}
		let json: unknown;
		try {
			json = JSON.parse(text);
		} catch {
			warn(`The settings in ${file} are not valid JSON; using defaults.`);
			return empty();
		}
		const parsed = schema.safeParse(json);
		if (parsed.success) return parsed.data;
		// Only the paths of the problems: messages could quote a key.
		const where = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(root)"))].join(", ");
		warn(`The settings in ${file} are invalid (${where}); using defaults.`);
		return empty();
	}

	async function writeNow(config: T): Promise<void> {
		const data = `${JSON.stringify(schema.parse(config), null, "\t")}\n`;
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

	function write(config: T): Promise<void> {
		// One write at a time, in order.
		const next = writing.then(() => writeNow(config));
		writing = next.catch(() => {});
		return next;
	}

	return { file, read, write };
}
