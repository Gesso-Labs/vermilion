/** Path containment: every path a caller names is resolved inside its project folder, symlinks included. */
import { realpath } from "node:fs/promises";
import path from "node:path";
import { ProjectPath } from "@design-studio/workspace";
import { CodePathError, CodeProjectError, isNotFound } from "./errors.ts";

/** Folders that aren't the project's source: never listed, never written. */
export const EXCLUDED_DIRS: ReadonlySet<string> = new Set(["node_modules", ".next", ".git", ".vermilion"]);
/** Folders that may hold anything (git hooks, Vermilion's own state): not even readable. */
const PRIVATE_DIRS: ReadonlySet<string> = new Set([".git", ".vermilion"]);
/** Files the workspace store keeps at the project root (manifest, thumbnail): not part of the site's code. */
export const RESERVED_ROOT_FILES: ReadonlySet<string> = new Set(["project.json", "thumbnail.png"]);

/** Names Windows maps to devices, with or without an extension. */
const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

export interface ResolvedPath {
	/** POSIX path relative to the project, e.g. "app/page.tsx". */
	rel: string;
	/** Absolute path on disk. */
	abs: string;
}

function isInside(root: string, target: string): boolean {
	const rel = path.relative(root, target);
	return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** The real (symlink-free) location of the project folder; not_found when it is missing. */
export async function realRoot(dir: string): Promise<string> {
	try {
		return await realpath(dir);
	} catch (err) {
		if (isNotFound(err)) throw new CodeProjectError("not_found", "The project folder is missing.");
		throw err;
	}
}

/**
 * Validates `input` (a POSIX path relative to the project) and resolves it under `dir`. Refuses absolute paths, drive
 * letters, `..`, Windows-only tricks (streams, trailing dots, device names), Vermilion's and git's private folders,
 * the store's root files, and anything whose nearest existing ancestor resolves (through symlinks) outside the project.
 * `write` also refuses dependency and build folders.
 */
export async function resolveProjectPath(dir: string, input: string, access: "read" | "write"): Promise<ResolvedPath> {
	if (!ProjectPath.safeParse(input).success || /^[\\/]/.test(input)) {
		throw new CodePathError(`"${input}" isn't a relative path inside the project.`);
	}
	// biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
	if (/[\u0000-\u001f]/.test(input)) throw new CodePathError("Paths can't contain control characters.");
	const segments = input.split(/[\\/]/).filter((s) => s !== "" && s !== ".");
	if (!segments.length) throw new CodePathError("The path must name a file in the project.");
	for (const segment of segments) {
		if (segment.includes(":") || /[. ]$/.test(segment) || DEVICE_NAME.test(segment)) {
			throw new CodePathError(`"${segment}" isn't a valid file or folder name.`);
		}
		const lower = segment.toLowerCase();
		if (PRIVATE_DIRS.has(lower) || (access === "write" && EXCLUDED_DIRS.has(lower))) {
			throw new CodePathError(`Files in ${segment}/ can't be ${access === "write" ? "changed" : "read"} here.`);
		}
	}
	if (segments.length === 1 && RESERVED_ROOT_FILES.has(segments[0].toLowerCase())) {
		throw new CodePathError(`${segments[0]} belongs to Vermilion, not to the site's code.`);
	}

	const root = path.resolve(dir);
	const abs = path.resolve(root, ...segments);
	if (abs === root || !isInside(root, abs)) throw new CodePathError(`"${input}" is outside the project.`);

	// The nearest existing ancestor (or the file itself) must really be inside the project once symlinks are resolved.
	const real = await realRoot(root);
	let probe = abs;
	for (;;) {
		try {
			const resolved = await realpath(probe);
			if (!isInside(real, resolved)) throw new CodePathError(`"${input}" leads outside the project.`);
			break;
		} catch (err) {
			if (!isNotFound(err)) throw err;
			if (probe === root) throw new CodeProjectError("not_found", "The project folder is missing.");
			probe = path.dirname(probe);
		}
	}
	return { rel: segments.join("/"), abs };
}
