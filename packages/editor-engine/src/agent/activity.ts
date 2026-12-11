/* What the agent panel says about the agent's work: tool step labels, the one-line summary of an activity group,
   durations and a run's changed files. DOM-free so it is unit-testable; agent-panel.ts renders it. */

const optString = (v: unknown) => (typeof v === "string" ? v : undefined);

export type StepStatus = "running" | "done" | "error";

/** One tool call as the panel tracks it. */
export interface StepInfo {
	name: string | undefined;
	args?: unknown;
	status: StepStatus;
}

interface ToolWords {
	/** While running, e.g. "Reading". */
	active: string;
	/** Once done, e.g. "Read". */
	done: string;
	/** Countable steps summarize as "Read 5 files": [singular, plural]. Others repeat `done` once. */
	unit?: readonly [string, string];
}

const FILE = ["file", "files"] as const;

const TOOL_WORDS: Record<string, ToolWords> = {
	design_read: { active: "Reading the design", done: "Read the design" },
	design_render: { active: "Looking at the design", done: "Looked at the design" },
	design_write: { active: "Building the design", done: "Built the design" },
	design_insert: { active: "Adding layers", done: "Added layers" },
	design_replace: { active: "Reworking a layer", done: "Reworked layers" },
	design_update: { active: "Editing layers", done: "Edited layers" },
	design_delete: { active: "Deleting layers", done: "Deleted layers" },
	design_arrange: { active: "Arranging layers", done: "Arranged layers" },
	design_artboard: { active: "Changing the artboard", done: "Changed the artboard" },
	design_add_image: { active: "Placing an image", done: "Placed", unit: ["image", "images"] },
	design_lint: { active: "Checking quality", done: "Checked quality" },
	design_undo: { active: "Undoing", done: "Undid changes" },
	web_search: { active: "Searching the web", done: "Searched the web" },
	todo: { active: "Planning", done: "Planned" },
	generate_image: { active: "Generating an image", done: "Generated", unit: ["image", "images"] },
	find_product_images: { active: "Finding product photos", done: "Found product photos" },
	code_list_files: { active: "Listing files", done: "Listed files" },
	code_read_file: { active: "Reading", done: "Read", unit: FILE },
	code_write_file: { active: "Writing", done: "Wrote", unit: FILE },
	code_edit_file: { active: "Editing", done: "Edited", unit: FILE },
	code_delete_file: { active: "Deleting", done: "Deleted", unit: FILE },
	site_pages: { active: "Listing pages", done: "Listed pages" },
	site_screenshot: { active: "Looking at the site", done: "Looked at the site" },
	site_check: { active: "Checking the site", done: "Checked the site" },
	code_add_media: { active: "Adding media", done: "Added", unit: ["image or video", "images and videos"] },
	code_list_media: { active: "Looking at your media", done: "Looked at your media" },
	code_add_package: { active: "Installing", done: "Installed packages" },
	vermilion_list_projects: { active: "Listing projects", done: "Listed projects" },
	vermilion_create_project: { active: "Creating a project", done: "Created a project" },
	vermilion_open_project: { active: "Opening the project", done: "Opened the project" },
	vermilion_guide: { active: "Reading the guide", done: "Read the guide" },
};

/** Tools that change the canvas design (counted as edits in a canvas run's footer). */
const DESIGN_EDITS: Record<string, true> = {
	design_write: true,
	design_insert: true,
	design_replace: true,
	design_update: true,
	design_delete: true,
	design_arrange: true,
	design_artboard: true,
	design_add_image: true,
	design_undo: true,
};

/** Code tools that change a file, by its `path` argument. */
const FILE_CHANGES: Record<string, true> = { code_write_file: true, code_edit_file: true, code_delete_file: true };

const wordsOf = (name: string | undefined): ToolWords =>
	name && Object.hasOwn(TOOL_WORDS, name) ? TOOL_WORDS[name] : { active: name || "Working", done: name || "Tool" };

/** A step's verb: "Reading" while it runs, "Read" once done; failed steps keep the active form ("Editing"). */
export const stepVerb = (step: StepInfo) => (step.status === "done" ? wordsOf(step.name).done : wordsOf(step.name).active);

/** The short argument shown next to a step's verb (a path, a route, a query); empty when there's nothing useful. */
export function stepArg(name: string | undefined, args: unknown): string {
	// Tool arguments are the agent's JSON: every field is read defensively below.
	const a: Record<string, unknown> = typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {};
	switch (name) {
		case "design_update":
			return Array.isArray(a.changes)
				? a.changes
						.map((c: unknown) => (typeof c === "object" && c !== null && "id" in c ? optString(c.id) : undefined))
						.filter(Boolean)
						.join(", ")
				: "";
		case "design_delete":
		case "design_arrange": {
			const ids: unknown[] = Array.isArray(a.ids) ? a.ids : [];
			return [a.action, ...ids].filter((v): v is string => typeof v === "string" && v !== "").join(" ");
		}
		case "design_render":
			return [optString(a.layer_id) && `zoom ${optString(a.layer_id)}`, a.annotate === true && "annotated"].filter(Boolean).join(", ");
		case "web_search":
			return optString(a.query) || "";
		case "generate_image":
			return optString(a.subject) || "";
		case "design_add_image":
			return optString(a.name) || "";
		case "code_add_media":
			return optString(a.name) || optString(a.source)?.split(/[?#]/)[0]?.split("/").at(-1) || "";
		case "code_add_package":
			return Array.isArray(a.packages) ? a.packages.filter((p): p is string => typeof p === "string").join(", ") : "";
		case "code_read_file":
		case "code_write_file":
		case "code_edit_file":
		case "code_delete_file":
			return optString(a.path) || "";
		case "site_screenshot": {
			const widths = Array.isArray(a.widths) ? a.widths.filter((w): w is number => typeof w === "number") : [];
			return [optString(a.route) || "/", widths.length ? `${widths.join(", ")} px` : ""].filter(Boolean).join(" · ");
		}
		case "site_check":
			return Array.isArray(a.routes) ? a.routes.filter((r): r is string => typeof r === "string").join(", ") : "";
		default:
			return "";
	}
}

const plural = (n: number, [one, many]: readonly [string, string]) => `${n} ${n === 1 ? one : many}`;

/**
 * One line for a group of steps, in the order the kinds first appear: "Read 5 files · Listed pages · Edited 2 files ·
 * Checked the site". Countable kinds count distinct arguments (reading one file twice is one file). Failures show
 * apart (see `openFailures`). Empty when there are no steps.
 */
export function activitySummary(steps: readonly StepInfo[]): string {
	const kinds = new Map<string, { words: ToolWords; keys: Set<string>; calls: number }>();
	for (const step of steps) {
		const key = step.name || "";
		let kind = kinds.get(key);
		if (!kind) {
			kind = { words: wordsOf(step.name), keys: new Set(), calls: 0 };
			kinds.set(key, kind);
		}
		kind.calls++;
		const arg = stepArg(step.name, step.args);
		if (arg) kind.keys.add(arg);
	}
	const parts = [...kinds.values()].map(({ words, keys, calls }) =>
		words.unit ? `${words.done} ${plural(keys.size || calls, words.unit)}` : words.done,
	);
	return parts.join(" · ");
}

/**
 * The failed steps of a group that still stand: a later call of the same tool on the same argument (a retry)
 * supersedes an earlier failure.
 */
export function openFailures<T extends StepInfo>(steps: readonly T[]): T[] {
	return steps.filter((step, i) => {
		if (step.status !== "error") return false;
		const arg = stepArg(step.name, step.args);
		return !steps.slice(i + 1).some((later) => later.name === step.name && stepArg(later.name, later.args) === arg);
	});
}

/** "<0.1 s", "0.4 s", "12 s", "1 m 05 s"; the panel's durations. */
export function formatDuration(ms: number): string {
	const s = Math.max(0, ms) / 1000;
	if (s < 0.1) return "<0.1 s";
	if (s < 1) return `${s.toFixed(1)} s`;
	if (s < 60) return `${Math.floor(s)} s`;
	const m = Math.floor(s / 60);
	return `${m} m ${String(Math.floor(s % 60)).padStart(2, "0")} s`;
}

/** Whole seconds for a live counter ("3 s"), so it doesn't flicker through tenths. */
export const formatElapsed = (ms: number) => `${Math.floor(Math.max(0, ms) / 1000)} s`;

/** A run clock: "0:42", "4:12", "1:02:03". */
export function formatClock(ms: number): string {
	const total = Math.floor(Math.max(0, ms) / 1000);
	const s = String(total % 60).padStart(2, "0");
	const m = Math.floor(total / 60);
	return m < 60 ? `${m}:${s}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${s}`;
}

/**
 * "Thinking…" while streaming, "Thought for 12 s" once done. Without a duration (restored from a transcript, which
 * keeps no timing) the length of the thought stands in: "Thought · 84 words".
 */
export function thinkingLabel(live: boolean, ms?: number, text = ""): string {
	if (live) return "Thinking…";
	if (ms !== undefined) return ms < 1000 ? "Thought for a moment" : `Thought for ${formatDuration(ms)}`;
	const words = text.split(/\s+/).filter(Boolean).length;
	return words ? `Thought · ${words} ${words === 1 ? "word" : "words"}` : "Thought";
}

/**
 * A preview of streaming (or finished) text: its latest finished sentence, whitespace-collapsed. While the newest
 * sentence is still being written the one before shows; a long sentence (or an unfinished first one) is cut at a word
 * boundary with "…", never mid-word.
 */
export function latestSentence(text: string, max = 220): string {
	const flat = text.replace(/\s+/g, " ").trim();
	if (!flat) return "";
	const sentences = flat.split(/(?<=[.!?:])\s+/);
	let pick = sentences[sentences.length - 1];
	const finished = /[.!?:)"'`*]$/.test(pick);
	if (!finished && sentences.length > 1) pick = sentences[sentences.length - 2];
	else if (!finished && pick.includes(" ")) pick = `${pick.slice(0, pick.lastIndexOf(" "))}…`;
	if (pick.length <= max) return pick;
	const cut = pick.slice(0, max);
	return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2))}…`;
}

/** Files a run's code tools changed (successful writes, edits and deletes), in first-change order. */
export function changedFiles(steps: readonly StepInfo[]): string[] {
	const files = new Set<string>();
	for (const step of steps) {
		if (step.status !== "done" || !step.name || !Object.hasOwn(FILE_CHANGES, step.name)) continue;
		const path = stepArg(step.name, step.args);
		if (path) files.add(path);
	}
	return [...files];
}

/** Successful design-changing tool calls of a canvas run. */
export const designEdits = (steps: readonly StepInfo[]) =>
	steps.filter((s) => s.status === "done" && !!s.name && Object.hasOwn(DESIGN_EDITS, s.name)).length;

/** "$0.012" below ten cents, "$0.25" above; empty for no cost. */
export const formatCost = (cost: number | undefined) => (cost ? `$${cost.toFixed(cost < 0.1 ? 3 : 2)}` : "");

/** The last path segment, for compact file lists. */
export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1) || path;
