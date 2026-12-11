/**
 * What a deploy uploads: every file of the project that its `.gitignore` files don't exclude, each with its SHA-1 (the
 * host's content address). Dependencies, build output, Vermilion's own state and secrets (`.env*`) never leave the
 * computer, whatever the ignore files say.
 */
import { createHash } from "node:crypto";
import { createReadStream, type Dirent, type Stats } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { DeployError } from "./errors.ts";
import { type IgnoreFile, isIgnored, parseGitignore } from "./gitignore.ts";

/** The most source files Vercel accepts in one deployment. */
export const MAX_DEPLOY_FILES = 15_000;
/** Vercel's source upload limit on the free plan; paid plans take up to MAX_DEPLOY_BYTES. */
export const FREE_PLAN_BYTES = 100 * 1024 * 1024;
export const MAX_DEPLOY_BYTES = 1024 * 1024 * 1024;

/** Folders that are never uploaded, at any depth. */
const NEVER_DIRS: ReadonlySet<string> = new Set(["node_modules", ".next", ".vermilion", ".git", ".vercel"]);
/** Files the workspace store keeps at the project root, and OS droppings anywhere. */
const RESERVED_ROOT_FILES: ReadonlySet<string> = new Set(["project.json", "thumbnail.png"]);
const JUNK_FILES: ReadonlySet<string> = new Set([".ds_store", "thumbs.db", "desktop.ini"]);
/** `.env`, `.env.local`, `.env.production`…: secrets stay on the computer. */
const ENV_FILE = /^\.env(\..*)?$/i;

const HASH_CONCURRENCY = 8;
const STREAM_ABOVE_BYTES = 4 * 1024 * 1024;

export interface DeployFile {
	/** POSIX path relative to the project, e.g. "app/page.tsx". */
	path: string;
	abs: string;
	sha: string;
	size: number;
}

export interface DeployFiles {
	/** Sorted by path. */
	files: DeployFile[];
	bytes: number;
	/** Changes exactly when a path or a file's content does. */
	fingerprint: string;
	/** `.env*` files that were left out (project paths), so the caller can say their values aren't published. */
	envFiles: string[];
}

/** SHA-1s by file, reused while a file's size and modification time stay the same. */
export type HashCache = Map<string, { size: number; mtimeMs: number; sha: string }>;

async function sha1(abs: string, size: number): Promise<string> {
	const hash = createHash("sha1");
	if (size <= STREAM_ABOVE_BYTES) return hash.update(await readFile(abs)).digest("hex");
	for await (const chunk of createReadStream(abs)) hash.update(chunk as Uint8Array);
	return hash.digest("hex");
}

const isMissing = (err: unknown) => err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ENOTDIR");

/** Lists and hashes the files a deploy of `dir` uploads. `cache` makes a repeat cost one `stat` per unchanged file. */
export async function collectFiles(dir: string, options: { cache?: HashCache; signal?: AbortSignal } = {}): Promise<DeployFiles> {
	const { cache, signal } = options;
	const found: { rel: string; abs: string }[] = [];
	const envFiles: string[] = [];

	async function walk(rel: string, inherited: readonly IgnoreFile[]): Promise<void> {
		signal?.throwIfAborted();
		let dirents: Dirent[];
		try {
			dirents = await readdir(path.join(dir, rel), { withFileTypes: true });
		} catch (err) {
			if (isMissing(err)) {
				if (rel === "") throw new DeployError("files", "The project folder is missing.");
				return;
			}
			throw err;
		}
		let ignores = inherited;
		if (dirents.some((d) => d.name === ".gitignore" && d.isFile())) {
			const text = await readFile(path.join(dir, rel, ".gitignore"), "utf8").catch(() => "");
			ignores = [...inherited, { base: rel, rules: parseGitignore(text) }];
		}
		for (const d of dirents) {
			const child = rel ? `${rel}/${d.name}` : d.name;
			const lower = d.name.toLowerCase();
			// Symlinks are neither: what they point to may be outside the project.
			if (d.isDirectory()) {
				if (!NEVER_DIRS.has(lower) && !isIgnored(ignores, child, true)) await walk(child, ignores);
			} else if (d.isFile()) {
				if (ENV_FILE.test(d.name)) envFiles.push(child);
				else if (JUNK_FILES.has(lower) || (!rel && RESERVED_ROOT_FILES.has(lower)) || isIgnored(ignores, child, false)) continue;
				else {
					found.push({ rel: child, abs: path.join(dir, rel, d.name) });
					if (found.length > MAX_DEPLOY_FILES) {
						throw new DeployError(
							"files",
							`This project has more than ${MAX_DEPLOY_FILES.toLocaleString("en-US")} files, which is more than Vercel accepts. Add folders that aren't part of the site to its .gitignore.`,
						);
					}
				}
			}
		}
	}
	await walk("", []);

	const files: DeployFile[] = [];
	let next = 0;
	async function worker(): Promise<void> {
		for (let item = found[next++]; item; item = found[next++]) {
			signal?.throwIfAborted();
			let stats: Stats;
			try {
				stats = await stat(item.abs);
			} catch (err) {
				// Deleted since it was listed.
				if (isMissing(err)) continue;
				throw err;
			}
			const known = cache?.get(item.abs);
			let sha: string;
			if (known && known.size === stats.size && known.mtimeMs === stats.mtimeMs) sha = known.sha;
			else {
				try {
					sha = await sha1(item.abs, stats.size);
				} catch (err) {
					if (isMissing(err)) continue;
					throw err;
				}
				cache?.set(item.abs, { size: stats.size, mtimeMs: stats.mtimeMs, sha });
			}
			files.push({ path: item.rel, abs: item.abs, sha, size: stats.size });
		}
	}
	await Promise.all(Array.from({ length: Math.min(HASH_CONCURRENCY, found.length) }, worker));

	files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	const fingerprint = createHash("sha1");
	let bytes = 0;
	for (const file of files) {
		fingerprint.update(`${file.path}\0${file.sha}\n`);
		bytes += file.size;
	}
	return { files, bytes, fingerprint: fingerprint.digest("hex"), envFiles: envFiles.sort() };
}

/** What stands in the way of deploying these files, or null. */
export function filesProblem(files: DeployFiles): DeployError | null {
	if (files.files.length === 0) return new DeployError("files", "This project has no files to publish yet.");
	if (files.bytes > MAX_DEPLOY_BYTES) {
		return new DeployError(
			"files",
			`This project is ${formatBytes(files.bytes)}; Vercel accepts up to ${formatBytes(MAX_DEPLOY_BYTES)}. Large videos are the usual reason: host them elsewhere and link to them.`,
		);
	}
	return null;
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}
