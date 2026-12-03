/** The project's files: listing, text reads, versioned writes and deletes, all contained in the project folder. */
import type { Dirent, Stats } from "node:fs";
import { mkdir, open, readdir, readFile, stat, unlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { type FileContent, type FileList, MAX_TEXT_FILE_BYTES, type WriteFile } from "@design-studio/workspace";
import { CodeProjectError, ConflictError, isNotFound } from "./errors.ts";
import { EXCLUDED_DIRS, RESERVED_ROOT_FILES, realRoot, resolveProjectPath } from "./paths.ts";

/** Listings stop here: a site's own source never comes close, a stray data folder might. */
export const MAX_LISTED_FILES = 5000;

const TEXT_EXTENSIONS = new Set(
	"ts tsx js jsx mjs cjs mts cts json jsonc css scss sass less html htm md mdx txt svg xml yml yaml toml csv map graphql gql lock env"
		.split(" ")
		.map((e) => `.${e}`),
);
const BINARY_EXTENSIONS = new Set(
	"png jpg jpeg gif webp avif ico bmp tif tiff heic woff woff2 ttf otf eot mp4 webm mov mp3 wav ogg flac pdf zip gz tgz tar 7z wasm bin exe dll so dylib lockb"
		.split(" ")
		.map((e) => `.${e}`),
);
const SNIFF_BYTES = 8000;

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** Text: valid UTF-8 without NUL bytes. */
function decodeText(bytes: Uint8Array): string | null {
	if (bytes.includes(0)) return null;
	try {
		return utf8.decode(bytes);
	} catch {
		return null;
	}
}

/** Whether the code panel can open the file: by extension when it's telling, else by its first bytes. */
async function isTextFile(abs: string, size: number): Promise<boolean> {
	if (size > MAX_TEXT_FILE_BYTES) return false;
	const ext = path.extname(abs).toLowerCase();
	if (TEXT_EXTENSIONS.has(ext) || (ext === "" && path.basename(abs).startsWith("."))) return true;
	if (BINARY_EXTENSIONS.has(ext)) return false;
	const handle = await open(abs, "r");
	try {
		const buffer = new Uint8Array(Math.min(size, SNIFF_BYTES));
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		const sample = buffer.subarray(0, bytesRead);
		if (sample.includes(0)) return false;
		// A sample may cut a multi-byte character in half; only a whole file must decode cleanly.
		return bytesRead < SNIFF_BYTES ? decodeText(sample) !== null : true;
	} finally {
		await handle.close();
	}
}

/** `updatedAt` of a file: its modification time at millisecond precision. */
const versionOf = (stats: Stats) => new Date(Math.floor(stats.mtimeMs)).toISOString();

async function statOrNull(abs: string): Promise<Stats | null> {
	try {
		return await stat(abs);
	} catch (err) {
		if (isNotFound(err)) return null;
		throw err;
	}
}

/** Every file of the project except dependencies, build output, git and Vermilion state; symlinks are skipped. */
export async function listFiles(dir: string): Promise<FileList> {
	const root = await realRoot(dir);
	const files: FileList["files"] = [];
	const pending = [""];
	while (pending.length && files.length < MAX_LISTED_FILES) {
		const rel = pending.pop() ?? "";
		let dirents: Dirent[];
		try {
			dirents = await readdir(path.join(root, rel), { withFileTypes: true });
		} catch (err) {
			if (isNotFound(err)) continue;
			throw err;
		}
		for (const d of dirents) {
			const child = rel ? `${rel}/${d.name}` : d.name;
			if (d.isDirectory()) {
				if (!EXCLUDED_DIRS.has(d.name.toLowerCase())) pending.push(child);
				continue;
			}
			if (!d.isFile() || (!rel && RESERVED_ROOT_FILES.has(d.name.toLowerCase()))) continue;
			const abs = path.join(root, child);
			const stats = await statOrNull(abs);
			if (!stats) continue;
			files.push({ path: child, size: stats.size, text: await isTextFile(abs, stats.size) });
			if (files.length >= MAX_LISTED_FILES) break;
		}
	}
	return { files: files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) };
}

/** A text file (≤ MAX_TEXT_FILE_BYTES) with its version for `WriteFile.baseUpdatedAt`. */
export async function readTextFile(dir: string, file: string): Promise<FileContent> {
	const { rel, abs } = await resolveProjectPath(dir, file, "read");
	const stats = await statOrNull(abs);
	if (!stats) throw new CodeProjectError("not_found", `There is no file ${rel}.`);
	if (!stats.isFile()) throw new CodeProjectError("invalid", `${rel} is a folder, not a file.`);
	if (stats.size > MAX_TEXT_FILE_BYTES) {
		throw new CodeProjectError("too_large", `${rel} is ${stats.size} bytes; text files are limited to ${MAX_TEXT_FILE_BYTES} bytes.`);
	}
	const content = decodeText(new Uint8Array(await readFile(abs)));
	if (content === null) throw new CodeProjectError("invalid", `${rel} isn't a text file.`);
	return { path: rel, content, updatedAt: versionOf(stats) };
}

/** Writes in flight per file, so a version check and its write can't interleave with another write. */
const writing = new Map<string, Promise<unknown>>();

async function oneAtATime<T>(key: string, task: () => Promise<T>): Promise<T> {
	const run = (writing.get(key) ?? Promise.resolve()).then(task, task);
	const settled = run.catch(() => {});
	writing.set(key, settled);
	try {
		return await run;
	} finally {
		if (writing.get(key) === settled) writing.delete(key);
	}
}

/**
 * Creates or replaces a text file, creating its folders. A non-null `baseUpdatedAt` must match the file's current
 * version (a deleted file conflicts too); null overwrites. The new version is always later than the one it replaced.
 */
export async function writeTextFile(dir: string, write: WriteFile): Promise<FileContent> {
	const { rel, abs } = await resolveProjectPath(dir, write.path, "write");
	const bytes = Buffer.byteLength(write.content, "utf8");
	if (bytes > MAX_TEXT_FILE_BYTES) {
		throw new CodeProjectError("too_large", `${rel} would be ${bytes} bytes; text files are limited to ${MAX_TEXT_FILE_BYTES} bytes.`);
	}
	if (write.content.includes("\u0000")) throw new CodeProjectError("invalid", "Text files can't contain NUL characters.");
	return oneAtATime(process.platform === "win32" ? abs.toLowerCase() : abs, async () => {
		const before = await statOrNull(abs);
		if (before && !before.isFile()) throw new CodeProjectError("invalid", `${rel} is a folder, not a file.`);
		if (write.baseUpdatedAt !== null) {
			if (!before) throw new ConflictError(`${rel} was deleted since it was loaded.`);
			if (Date.parse(write.baseUpdatedAt) !== Date.parse(versionOf(before))) {
				throw new ConflictError(`${rel} was changed elsewhere since it was loaded.`);
			}
		}
		try {
			await mkdir(path.dirname(abs), { recursive: true });
		} catch (err) {
			if (err instanceof Error && "code" in err && (err.code === "EEXIST" || err.code === "ENOTDIR")) {
				throw new CodeProjectError("invalid", `A file is in the way of ${rel}'s folder.`);
			}
			throw err;
		}
		// Written in place (one change event for the dev server's watcher, no rename races with it on Windows).
		await writeFile(abs, write.content, "utf8");
		let after = await stat(abs);
		if (before && Math.floor(after.mtimeMs) <= Math.floor(before.mtimeMs)) {
			await utimes(abs, after.atime, new Date(Math.floor(before.mtimeMs) + 1));
			after = await stat(abs);
		}
		return { path: rel, content: write.content, updatedAt: versionOf(after) };
	});
}

export async function deleteProjectFile(dir: string, file: string): Promise<void> {
	const { rel, abs } = await resolveProjectPath(dir, file, "write");
	const stats = await statOrNull(abs);
	if (!stats) throw new CodeProjectError("not_found", `There is no file ${rel}.`);
	if (!stats.isFile()) throw new CodeProjectError("invalid", `${rel} is a folder; only files can be deleted.`);
	await unlink(abs);
}
