/** File-system helpers for the workspace store: atomic writes, validated reads, path containment, names. */
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";
import type { ApiError } from "../index.ts";

/** A failure the HTTP layer turns into an `ApiError` response. */
export class WorkspaceError extends Error {
	override name = "WorkspaceError";
	constructor(
		readonly code: ApiError["code"],
		message: string,
	) {
		super(message);
	}
}

export function isNotFound(err: unknown): boolean {
	return err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ENOTDIR");
}

/** Writes a hidden sibling temp file and renames it over `file`, so a crash never leaves a half-written file. */
export async function writeFileAtomic(file: string, data: string | Uint8Array): Promise<void> {
	const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
	try {
		await writeFile(temp, data);
		await rename(temp, file);
	} catch (err) {
		await rm(temp, { force: true }).catch(() => {});
		throw err;
	}
}

export function writeJsonAtomic(file: string, data: unknown): Promise<void> {
	return writeFileAtomic(file, `${JSON.stringify(data, null, "\t")}\n`);
}

export type ReadResult<T> = { status: "ok"; data: T } | { status: "missing" } | { status: "invalid"; reason: string };

/** Reads a JSON file and validates it; never throws for a missing, unreadable or malformed file. */
export async function readValid<T>(file: string, schema: z.ZodType<T>): Promise<ReadResult<T>> {
	let text: string;
	try {
		text = await readFile(file, "utf8");
	} catch (err) {
		if (isNotFound(err)) return { status: "missing" };
		return { status: "invalid", reason: err instanceof Error ? err.message : String(err) };
	}
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return { status: "invalid", reason: "not valid JSON" };
	}
	const parsed = schema.safeParse(json);
	if (parsed.success) return { status: "ok", data: parsed.data };
	const where = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "(root)"))].join(", ");
	return { status: "invalid", reason: `invalid ${where}` };
}

/** Resolves `segments` under `base` and refuses anything that would land outside it (or on `base` itself). */
export function inside(base: string, ...segments: string[]): string {
	const root = path.resolve(base);
	const target = path.resolve(root, ...segments);
	const rel = path.relative(root, target);
	if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
		throw new WorkspaceError("invalid", "That path is outside its workspace.");
	}
	return target;
}

const MAX_SLUG = 60;

/** A URL-safe id from a display name: "Café Menu!" → "cafe-menu". Names without Latin letters or digits get `fallback`. */
export function slugify(name: string, fallback: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+/, "")
		.slice(0, MAX_SLUG)
		.replace(/-+$/, "");
	return slug || fallback;
}

/** Names Windows refuses for files and folders, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const FORBIDDEN_CHARS = new Set([...'<>:"/\\|?*']);
const MAX_FOLDER = 80;

/** A folder name close to the display name that every OS accepts: "Client: Acme" → "Client Acme". */
export function folderName(name: string, fallback: string): string {
	const safe = [...name.normalize("NFC")]
		.map((c) => ((c.codePointAt(0) ?? 0) < 32 || c === "\u007f" || FORBIDDEN_CHARS.has(c) ? " " : c))
		.join("")
		.replace(/\s+/g, " ")
		.replace(/^[\s.]+|[\s.]+$/g, "")
		.slice(0, MAX_FOLDER)
		.trim();
	return safe || fallback;
}

/**
 * `base`, or `base` + separator + 2, 3, … until the name is free. `taken` holds lower-cased names (folders compare
 * case-insensitively on Windows and macOS); reserved device names are never free.
 */
export function uniqueName(base: string, taken: ReadonlySet<string>, separator: string, maxLength: number): string {
	const free = (name: string) => !taken.has(name.toLowerCase()) && !RESERVED.test(name);
	if (free(base)) return base;
	for (let n = 2; ; n++) {
		const suffix = `${separator}${n}`;
		const name = `${base.slice(0, maxLength - suffix.length).replace(/[-\s]+$/, "")}${suffix}`;
		if (free(name)) return name;
	}
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(bytes: Uint8Array): boolean {
	return bytes.length > PNG_SIGNATURE.length && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}
