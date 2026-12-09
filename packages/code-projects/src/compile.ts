/**
 * The dev server's compiler state, read from `next dev` output (Turbopack and webpack).
 *
 * Next 16 prints "✓ Compiled in 32ms" after a rebuild (webpack: "○ Compiling / ..." before it), " GET / 200 in 36ms"
 * per request, and errors as a block: a "⨯ ./app/page.tsx:14:1" header or a "⨯ Error: boom" line, then the message,
 * a code frame and stack frames such as "at Home (app\page.tsx:4:9)". The first error of a block wins; later lines
 * only fill in its location when it had none.
 */
import path from "node:path";

export interface CompileStatus {
	state: "compiling" | "ok" | "error";
	message: string | null;
	/** POSIX path relative to the project. */
	file: string | null;
	/** 1-based. */
	line: number | null;
}

export const COMPILE_OK: CompileStatus = { state: "ok", message: null, file: null, line: null };
export const COMPILE_PENDING: CompileStatus = { state: "compiling", message: null, file: null, line: null };

const MAX_MESSAGE = 500;

const COMPILING = /^\s*(?:○\s*)?Compiling\b/;
const COMPILED = /^\s*✓\s*(?:Compiled|Ready)\b/;
/** A request answered after the rebuild: the route compiled. */
const REQUEST_OK = /^\s*(?:GET|HEAD|POST)\s+\S+\s+(?:2\d\d|3\d\d|404)\s+in\b/;
const ERROR_MARK = /^\s*⨯\s*/;
const ERROR_LINE = /^\s*(?:[A-Z]\w*)?Error:|Failed to compile|Module not found/;
/** Code frames ("> 12 |   <p>", "     | ^") and stack frames carry no message of their own. */
const CODE_FRAME = /^\s*>?\s*\d*\s*\|/;
const STACK_FRAME = /^\s*\[?at\s/;
/** Errors Next forwards from the browser (a connected preview) carry this prefix. */
const BROWSER_PREFIX = /^\s*\[browser\]\s?/;
/** `⨯ ./app/page.tsx:14:1`: the error header is the location alone. */
const HEADER_LOCATION = /^\s*⨯\s*(?:\.[\\/])?((?:[\w@$()[\]{}.-]+[\\/])*[\w@$()[\]{}.-]+\.[A-Za-z0-9]{1,6})(?::(\d+)(?::\d+)?)?\s*$/;
/** `./app/page.tsx:23:7` on a line of its own, right before the error it locates (the browser's report). */
const BARE_LOCATION = /^\s*\.[\\/]((?:[\w@$()[\]{}.-]+[\\/])*[\w@$()[\]{}.-]+\.[A-Za-z0-9]{1,6})(?::(\d+)(?::\d+)?)?\s*$/;
/** `at Home (app\page.tsx:4:9)` or `at ./lib/data.ts:3:1`. */
const FRAME_LOCATION = /^\s*\[?at\s+(?:[^(]*\()?(?:\.[\\/])?([^\s():[\]]+\.[A-Za-z0-9]{1,6}):(\d+)(?::\d+)?\)?\]?\s*$/;
const IGNORED_PATH = /(?:^|[\\/])(?:node_modules|\.next)(?:[\\/]|$)/;

function located(file: string, line: string | undefined): { file: string; line: number | null } | null {
	const parts = file.split(/[\\/]/).filter((s) => s && s !== ".");
	if (!parts.length || parts[0] === ".." || path.win32.isAbsolute(file) || file.startsWith("/") || IGNORED_PATH.test(file)) return null;
	const n = line === undefined ? null : Number(line);
	return { file: parts.join("/"), line: n !== null && Number.isSafeInteger(n) && n > 0 ? n : null };
}

/**
 * The project-relative POSIX path and line a line of output points at: an error header, a stack frame, or an
 * absolute path inside `root` (the project folder). Dependencies and Next's own files don't count; neither do paths
 * merely mentioned in a message (an import specifier is relative to its importer, not to the project).
 */
export function parseLocation(text: string, root: string | null): { file: string; line: number | null } | null {
	if (root) {
		const prefix = `${path.resolve(root)}${path.sep}`;
		const at = (process.platform === "win32" ? text.toLowerCase() : text).indexOf(
			process.platform === "win32" ? prefix.toLowerCase() : prefix,
		);
		if (at >= 0) {
			const match = /^([^:*?"<>|\s]+\.[A-Za-z0-9]{1,6})(?::(\d+))?/.exec(text.slice(at + prefix.length));
			const found = match?.[1] ? located(match[1], match[2]) : null;
			if (found) return found;
		}
	}
	const match = HEADER_LOCATION.exec(text) ?? FRAME_LOCATION.exec(text) ?? BARE_LOCATION.exec(text);
	return match?.[1] ? located(match[1], match[2]) : null;
}

const clean = (text: string) =>
	text
		.replace(ERROR_MARK, "")
		.replace(/^\s*Error:\s*/, "")
		.trim()
		.slice(0, MAX_MESSAGE) || null;

export const sameCompileStatus = (a: CompileStatus, b: CompileStatus) =>
	a.state === b.state && a.message === b.message && a.file === b.file && a.line === b.line;

export interface CompileTracker {
	/** Feeds one output line (without ANSI codes); returns the new status when it changed. */
	feed(line: string): CompileStatus | null;
	current(): CompileStatus;
	/** Sets the status from outside (a source change, a restart). */
	set(status: CompileStatus): void;
	/** When the output last reported a finished build or an error (`now()` time; 0: never). */
	settledAt(): number;
}

/** `root` (the project folder) turns absolute paths in the output into project paths. */
export function createCompileTracker(root: string | null = null, now: () => number = Date.now): CompileTracker {
	let status: CompileStatus = COMPILE_OK;
	/** Inside an error block: its header named a location but the message is still to come. */
	let awaitingMessage = false;
	/** A location on a line of its own, for the error on the next line. */
	let lead: { file: string; line: number | null } | null = null;
	let settled = 0;

	function change(next: CompileStatus): CompileStatus | null {
		if (next.state !== "compiling") settled = now();
		const same = sameCompileStatus(next, status);
		status = next;
		return same ? null : next;
	}

	function feed(raw: string): CompileStatus | null {
		const line = raw.replace(BROWSER_PREFIX, "").trimEnd();
		if (!line.trim()) return null;
		const before = lead;
		lead = null;
		if (COMPILED.test(line)) {
			awaitingMessage = false;
			return change(COMPILE_OK);
		}
		if (COMPILING.test(line)) {
			awaitingMessage = false;
			return change(COMPILE_PENDING);
		}
		if (REQUEST_OK.test(line)) return status.state === "compiling" ? change(COMPILE_OK) : null;

		const marked = ERROR_MARK.test(line);
		if (status.state !== "error") {
			if (BARE_LOCATION.test(line)) {
				lead = parseLocation(line, root);
				return null;
			}
			if (!marked && !ERROR_LINE.test(line)) return null;
			const location = parseLocation(line, root) ?? before;
			// "⨯ ./app/page.tsx:14:1": the header is only the location; the message is on the next line.
			awaitingMessage = HEADER_LOCATION.test(line);
			return change({
				state: "error",
				message: awaitingMessage ? null : clean(line),
				file: location?.file ?? null,
				line: location?.line ?? null,
			});
		}

		// Inside an error: fill in what the first lines didn't say.
		if (CODE_FRAME.test(line)) return null;
		let { message, file, line: lineNo } = status;
		if (awaitingMessage && !marked && !STACK_FRAME.test(line)) {
			message = clean(line);
			awaitingMessage = false;
		}
		if (file === null) {
			const location = parseLocation(line, root);
			if (location) ({ file, line: lineNo } = location);
		}
		// A second header before any message ("⨯ ./app/globals.css" after a bare stack): its next line is the message.
		if (marked && message === null) awaitingMessage = true;
		return change({ state: "error", message, file, line: lineNo });
	}

	return {
		feed,
		current: () => status,
		set(next) {
			awaitingMessage = false;
			status = next;
		},
		settledAt: () => settled,
	};
}
