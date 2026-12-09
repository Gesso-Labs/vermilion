/* Pure helpers of the website editor's live updates: project events applied to the file list, the project's
   structure at a glance, and the agent's tool calls in words. */
import type { AgentToolEvent, ProjectEvent } from "@design-studio/editor-engine";
import type { FileList, PageList } from "@design-studio/workspace";
import { z } from "zod";
import { isInMediaFolder } from "./media";

export type FileEntry = FileList["files"][number];
export type SitePage = PageList["pages"][number];
export type LiveEvent = ProjectEvent["event"];
export type FilesEvent = Extract<LiveEvent, { kind: "files" }>;
export type DevEvent = Extract<LiveEvent, { kind: "dev" }>;
export type CompileEvent = Extract<LiveEvent, { kind: "compile" }>;
export type CompileState = Omit<CompileEvent, "kind">;

/** Extensions the code panel opens (the server decides for real; this only shapes a new row until the list is re-read). */
const TEXT_FILE = /\.(tsx?|jsx?|[mc][jt]s|jsonc?|css|scss|sass|less|html?|mdx?|txt|svg|xml|ya?ml|toml|csv|map|graphql|gql|lock|env)$/i;

/**
 * The file list after a `files` event: removed paths dropped, added ones inserted (size unknown until the list is
 * re-read). Returns `files` itself when nothing changed.
 */
export function applyFilesEvent(files: readonly FileEntry[], event: FilesEvent): FileEntry[] {
	const removed = new Set(event.removed);
	const known = new Set(files.map((f) => f.path));
	const added = event.added.filter((p) => !known.has(p) && !removed.has(p));
	if (added.length === 0 && !files.some((f) => removed.has(f.path))) return files as FileEntry[];
	const next = files.filter((f) => !removed.has(f.path));
	for (const path of added) next.push({ path, size: 0, text: TEXT_FILE.test(path) || /(^|\/)\.[^/.]+$/.test(path) });
	return next.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Parent folders of a file path, outermost first: "a/b/c.ts" → ["a", "a/b"]. */
export function ancestors(path: string): string[] {
	const parts = path.split("/");
	return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

/** Files that change what the dev server builds beyond a hot reload: a full reload of the preview follows them. */
export const isConfigFile = (path: string) => /^(package\.json|tsconfig\.json|(next|postcss|tailwind)\.config\.\w+)$/.test(path);

export interface ProjectSummary {
	components: string[];
	styles: string[];
	config: string[];
	/** Images and videos in public/images and public/videos. */
	media: string[];
}

/** The project's structure at a glance (pages come from the server's page list). */
export function summarize(files: readonly FileEntry[]): ProjectSummary {
	const summary: ProjectSummary = { components: [], styles: [], config: [], media: [] };
	for (const { path } of files) {
		if (/^(src\/)?components\/.+\.[jt]sx?$/.test(path)) summary.components.push(path);
		else if (/\.(css|scss|sass|less)$/.test(path)) summary.styles.push(path);
		else if (isConfigFile(path)) summary.config.push(path);
		else if (isInMediaFolder(path)) summary.media.push(path);
	}
	return summary;
}

/** What an agent tool does to a file, as the tree shows it. */
export type FileWork = "reading" | "editing" | "writing" | "deleting";

const FILE_WORK: Record<string, FileWork> = {
	code_read_file: "reading",
	code_edit_file: "editing",
	code_write_file: "writing",
	code_delete_file: "deleting",
};

/** The tool arguments this file reads (the agent's own tool schemas, as the server relays them). */
const FileArgs = z.object({ path: z.string().min(1) });
const ScreenshotArgs = z.object({ route: z.string().optional(), widths: z.array(z.number()).min(1).optional() });
const PackageArgs = z.object({ packages: z.array(z.string()).min(1) });

/** The project file a tool call works on, with what it does to it; null for other tools. */
export function toolFile(name: string, args: unknown): { path: string; work: FileWork } | null {
	const work = FILE_WORK[name];
	const parsed = FileArgs.safeParse(args);
	if (!work || !parsed.success) return null;
	return { path: parsed.data.path.replace(/\\/g, "/").replace(/^\.\//, ""), work };
}

/** One step of the agent in words: "Editing app/page.tsx", "Checking the site at 1440 and 390 px". */
export function describeTool(event: Pick<AgentToolEvent, "name" | "args">): string {
	const file = toolFile(event.name, event.args);
	if (file) return `${file.work[0]?.toUpperCase()}${file.work.slice(1)} ${file.path}`;
	switch (event.name) {
		case "code_list_files":
			return "Looking through the files";
		case "site_pages":
			return "Reading the page list";
		case "site_screenshot": {
			const parsed = ScreenshotArgs.safeParse(event.args);
			const { route = "/", widths = [1440, 390] } = parsed.success ? parsed.data : {};
			const at = widths.length > 1 ? `${widths.slice(0, -1).join(", ")} and ${widths.at(-1)} px` : `${widths[0]} px`;
			return `Checking ${route === "/" ? "the site" : route} at ${at}`;
		}
		case "site_check":
			return "Checking types and routes";
		case "web_search":
			return "Searching the web";
		case "generate_image":
			return "Generating an image";
		case "find_product_images":
			return "Looking for product images";
		case "code_add_media":
			return "Adding an image or video to the site";
		case "code_list_media":
			return "Looking at your images and videos";
		case "code_add_package": {
			const parsed = PackageArgs.safeParse(event.args);
			return parsed.success ? `Installing ${parsed.data.packages.join(", ")}` : "Installing packages";
		}
		case "todo":
			return "Planning the steps";
		case "vermilion_open_project":
			return "Opening the project";
		case "vermilion_guide":
			return "Reading the Vermilion guide";
		default: {
			const words = event.name.replace(/^(code|site|design|vermilion)_/, "").replace(/_/g, " ");
			return `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
		}
	}
}

/** The first changed line range between two versions of a text (0-based, inclusive), or null when they're equal. */
export function changedLines(before: string, after: string): { from: number; to: number } | null {
	if (before === after) return null;
	const a = before.split("\n");
	const b = after.split("\n");
	let start = 0;
	while (start < a.length && start < b.length && a[start] === b[start]) start++;
	let endA = a.length - 1;
	let endB = b.length - 1;
	while (endA >= start && endB >= start && a[endA] === b[endB]) {
		endA--;
		endB--;
	}
	// Only deletions: mark the line where they were.
	if (endB < start) return { from: Math.min(start, b.length - 1), to: Math.min(start, b.length - 1) };
	return { from: start, to: endB };
}
