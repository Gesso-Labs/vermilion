/**
 * Watches a project folder for file changes (recursive `fs.watch`; one watcher per folder where the platform has no
 * recursive watching), ignoring dependencies, build output, git, Vermilion's state, the store's root files and
 * editors' temporary files. Changes are batched (~150 ms), classified as added/changed/removed against the files
 * known so far, and attributed to whoever wrote them: the agent's code tools and the files API record their writes
 * (see `WriteLog`), anything else is "external". The route list is recomputed when a file under `app/` changes and
 * reported only when it actually changed.
 */
import { type Dirent, type FSWatcher, type Stats, watch } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import type { PageList } from "@design-studio/workspace";
import { isNotFound } from "./errors.ts";
import { MAX_LISTED_FILES } from "./files.ts";
import { listPages } from "./pages.ts";
import { EXCLUDED_DIRS, RESERVED_ROOT_FILES } from "./paths.ts";

/** Who changed a file: an agent code tool, the user through the files API, or something else (an editor, git, Next). */
export type ChangeAuthor = "agent" | "user" | "external";

export interface FilesChange {
	kind: "files";
	added: string[];
	changed: string[];
	removed: string[];
	by: ChangeAuthor;
}

export interface PagesChange {
	kind: "pages";
	pages: PageList["pages"];
}

export const BATCH_MS = 150;
/** How long a recorded write claims the file's changes: long enough for the watcher's batch, short enough not to
 * swallow an unrelated edit made right after. */
export const WRITE_CLAIM_MS = 2000;

/** Files written by the agent or the user, so the watcher can tell their changes from external ones. */
export interface WriteLog {
	record(dir: string, file: string, by: Exclude<ChangeAuthor, "external">): void;
	authorOf(dir: string, file: string): ChangeAuthor;
}

const fileKey = (dir: string, file: string) => {
	const abs = path.resolve(dir, ...file.split(/[\\/]/).filter((s) => s && s !== "."));
	return process.platform === "win32" ? abs.toLowerCase() : abs;
};

export function createWriteLog(now: () => number = Date.now): WriteLog {
	const writes = new Map<string, { by: Exclude<ChangeAuthor, "external">; until: number }>();
	return {
		record(dir, file, by) {
			const t = now();
			for (const [key, w] of writes) if (w.until < t) writes.delete(key);
			writes.set(fileKey(dir, file), { by, until: t + WRITE_CLAIM_MS });
		},
		authorOf(dir, file) {
			const w = writes.get(fileKey(dir, file));
			return w && w.until >= now() ? w.by : "external";
		},
	};
}

/** Editors' swap, backup and atomic-save files, and the workspace store's own temp files. */
const TEMP_FILE = /(?:~|\.sw[a-p]|\.tmp|\.temp|\.crswap|___jb_(?:tmp|old)___|\.orig)$|^(?:\.#|#.*#$|4913$|\.DS_Store$|Thumbs\.db$)/i;

/** POSIX path relative to the project, or null when the change can't matter to the site's code. */
export function relevantPath(raw: string): string | null {
	const segments = raw.split(/[\\/]/).filter((s) => s && s !== ".");
	if (!segments.length) return null;
	for (const s of segments) if (EXCLUDED_DIRS.has(s.toLowerCase())) return null;
	const name = segments[segments.length - 1] ?? "";
	if (TEMP_FILE.test(name)) return null;
	if (segments.length === 1 && RESERVED_ROOT_FILES.has(name.toLowerCase())) return null;
	return segments.join("/");
}

/** Whether a change under this path can change the routes (App Router folders, or the folders holding them). */
const PAGES_PATH = /^(?:src\/)?app(?:\/|$)|^src$/;
/** Source the dev server compiles: a change here means a rebuild is coming. */
const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|css|scss|sass|mdx)$/i;

export interface FileWatcherOptions {
	writes: WriteLog;
	onChange(change: FilesChange | PagesChange): void;
	/** A source file changed (unbatched, so the dev server's rebuild can be shown at once). */
	onSource?(): void;
	/** The watcher stopped on its own (the folder was removed); it is closed already. */
	onError?(err: Error): void;
	batchMs?: number;
}

export interface FileWatcher {
	/** Resolves once the known files and routes have been read (changes before that are still reported). */
	ready: Promise<void>;
	close(): void;
}

const signature = (s: Stats) => `${s.size}:${s.mtimeMs}`;

async function lstatOrNull(abs: string): Promise<Stats | null> {
	try {
		return await lstat(abs);
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
}

export function watchFiles(dir: string, options: FileWatcherOptions): FileWatcher {
	const root = path.resolve(dir);
	const batchMs = options.batchMs ?? BATCH_MS;
	/** Every file of the project (POSIX path → size and mtime), and every folder. */
	const files = new Map<string, string>();
	const folders = new Set<string>();
	let pagesJson = "";
	const pending = new Set<string>();
	/** A change without a file name (the platform's event buffer overflowed): everything is compared again. */
	let rescan = false;
	let timer: Timer | undefined;
	let closed = false;
	/** Folder watchers when there is no recursive watching ("" is the root). */
	const perFolder = new Map<string, FSWatcher>();
	let recursive: FSWatcher | null = null;

	function fail(err: unknown): void {
		if (closed) return;
		close();
		options.onError?.(err instanceof Error ? err : new Error(String(err)));
	}

	function onRaw(base: string, filename: string | null): void {
		if (closed) return;
		if (filename === null) rescan = true;
		else {
			const rel = relevantPath(base ? `${base}/${filename}` : filename);
			if (rel === null) return;
			pending.add(rel);
			if (SOURCE_FILE.test(rel)) options.onSource?.();
		}
		timer ??= setTimeout(flush, batchMs);
	}

	function watchFolder(rel: string): void {
		if (closed || perFolder.has(rel)) return;
		try {
			const w = watch(path.join(root, rel), (_event, filename) => onRaw(rel, filename === null ? null : String(filename)));
			w.on("error", (err) => {
				// A removed subfolder ends its own watcher; only the root's matters.
				w.close();
				perFolder.delete(rel);
				if (!rel) fail(err);
			});
			perFolder.set(rel, w);
		} catch (err) {
			if (!rel) throw err;
		}
	}

	try {
		recursive = watch(root, { recursive: true }, (_event, filename) => onRaw("", filename === null ? null : String(filename)));
		recursive.on("error", fail);
	} catch {
		// No recursive watching here: one watcher per folder, added as folders appear (see `scan`).
		watchFolder("");
	}

	/** Every file and folder under `rel` ("" for the whole project), like `listFiles`: no symlinks, no excluded folders. */
	async function scan(rel: string, found: Map<string, string>, dirs: Set<string>): Promise<void> {
		const queue = [rel];
		while (queue.length && found.size < MAX_LISTED_FILES) {
			const folder = queue.pop() ?? "";
			let dirents: Dirent[];
			try {
				dirents = await readdir(path.join(root, folder), { withFileTypes: true });
			} catch (err) {
				if (isNotFound(err)) continue;
				throw err;
			}
			if (folder) dirs.add(folder);
			if (!recursive) watchFolder(folder);
			for (const d of dirents) {
				const child = relevantPath(folder ? `${folder}/${d.name}` : d.name);
				if (child === null) continue;
				if (d.isDirectory()) queue.push(child);
				else if (d.isFile()) {
					const stats = await lstatOrNull(path.join(root, child));
					if (stats?.isFile()) found.set(child, signature(stats));
				}
			}
		}
	}

	async function routes(): Promise<PageList["pages"]> {
		try {
			return (await listPages(root)).pages;
		} catch (err) {
			// The folder is gone: the watcher's own error follows.
			if (err instanceof Error && "code" in err && err.code === "not_found") return [];
			throw err;
		}
	}

	const ready = (async () => {
		await scan("", files, folders);
		pagesJson = JSON.stringify(await routes());
	})();
	let work: Promise<void> = ready.catch(fail);

	function flush(): void {
		timer = undefined;
		const batch = [...pending];
		pending.clear();
		const all = rescan;
		rescan = false;
		work = work.then(() => apply(batch, all)).catch(fail);
	}

	async function apply(batch: string[], all: boolean): Promise<void> {
		if (closed) return;
		/** Per file, what happened to it in this batch. */
		const outcome = new Map<string, "added" | "changed" | "removed">();
		const settle = (rel: string, sig: string | null) => {
			const before = files.get(rel);
			if (sig === null) {
				if (before !== undefined) {
					files.delete(rel);
					outcome.set(rel, "removed");
				}
			} else if (before === undefined) {
				files.set(rel, sig);
				outcome.set(rel, "added");
			} else if (before !== sig) {
				files.set(rel, sig);
				outcome.set(rel, "changed");
			}
		};
		/** Forgets everything under a folder that is gone. */
		const dropFolder = (rel: string) => {
			folders.delete(rel);
			for (const f of [...folders]) if (f.startsWith(`${rel}/`)) folders.delete(f);
			for (const f of [...files.keys()]) if (f.startsWith(`${rel}/`)) settle(f, null);
			for (const [f, w] of perFolder) {
				if (f === rel || f.startsWith(`${rel}/`)) {
					w.close();
					perFolder.delete(f);
				}
			}
		};

		if (all) {
			const found = new Map<string, string>();
			const dirs = new Set<string>();
			await scan("", found, dirs);
			for (const f of [...files.keys()]) if (!found.has(f)) settle(f, null);
			for (const [f, sig] of found) settle(f, sig);
			folders.clear();
			for (const d of dirs) folders.add(d);
		}
		// Parents first: a folder that appeared is scanned whole, so its files needn't be looked at again.
		for (const rel of batch.sort()) {
			if (outcome.has(rel)) continue;
			const stats = await lstatOrNull(path.join(root, rel));
			if (stats?.isFile()) {
				if (folders.has(rel)) dropFolder(rel);
				settle(rel, signature(stats));
			} else if (stats?.isDirectory()) {
				if (files.has(rel)) settle(rel, null);
				// A known folder reports its own files; a new one (created or moved in) may hold files never reported.
				if (folders.has(rel)) continue;
				const found = new Map<string, string>();
				await scan(rel, found, folders);
				for (const [f, sig] of found) settle(f, sig);
			} else {
				settle(rel, null);
				dropFolder(rel);
			}
		}
		// The routes are read before anything is reported, so the file changes and the routes they led to go out together.
		const routesChanged = all || [...outcome.keys(), ...batch].some((rel) => PAGES_PATH.test(rel));
		const pages = routesChanged ? await routes() : null;
		if (closed) return;

		const groups = new Map<ChangeAuthor, FilesChange>();
		for (const [rel, what] of [...outcome].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
			const by = options.writes.authorOf(root, rel);
			let group = groups.get(by);
			if (!group) {
				group = { kind: "files", added: [], changed: [], removed: [], by };
				groups.set(by, group);
			}
			group[what].push(rel);
		}
		for (const group of groups.values()) options.onChange(group);

		if (pages === null) return;
		const json = JSON.stringify(pages);
		if (json === pagesJson) return;
		pagesJson = json;
		options.onChange({ kind: "pages", pages });
	}

	function close(): void {
		if (closed) return;
		closed = true;
		clearTimeout(timer);
		timer = undefined;
		recursive?.close();
		for (const w of perFolder.values()) w.close();
		perFolder.clear();
	}

	return { ready, close };
}
