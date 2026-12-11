/**
 * Server-side half of the tools: validates every tool call against its schema, runs the code tools on the open
 * code project (website or web app), runs the design tools that need the server (image downloads, page scraping)
 * and forwards the rest to the studio tab.
 */
import type { ToolExecutor } from "@design-studio/agent-core";
import type { CodeProjects } from "@design-studio/code-projects";
import type { ToolOutput } from "@design-studio/protocol";
import type { Renderer } from "@design-studio/renderer";
import { isCodeProjectType } from "@design-studio/workspace";
import { DESIGN_TOOLS } from "../index.ts";
import { CODE_HANDLERS, issues, NO_WEBSITE, type OpenProject } from "./code.ts";
import { resolveImage } from "./images.ts";
import { findPageImages, type ImagePreview, previewImage } from "./page-images.ts";
import { createSkillLibrary, type SkillLibrary } from "./skills.ts";

/** Runs a design tool inside the studio tab (see apps/server bridge). */
export type StudioCall = (name: string, args: unknown, signal: AbortSignal | undefined) => Promise<ToolOutput>;

export interface ToolExecutorOptions {
	callStudio: StudioCall;
	/** The project the agent works on (open in the tab that sent the latest prompt) with its folder; null when none is. */
	openProject(): Promise<OpenProject | null>;
	code: CodeProjects;
	renderer: Renderer;
	/** The skill library behind the skill_* tools (default: the repo's `kits/web-motion`). */
	skills?: SkillLibrary;
	/** A code tool changed the files of this project. */
	onFilesChanged?(open: OpenProject): void;
}

export const DESIGN_NEEDS_CANVAS =
	"The open project is a website or web app: design_* tools only work on canvas projects. Use the code_* and site_* tools instead.";

const toolsByName = new Map(DESIGN_TOOLS.map((t) => [t.name, t]));
const codeHandlers = new Map(Object.entries(CODE_HANDLERS));

export function createToolExecutor(options: ToolExecutorOptions): ToolExecutor {
	const { callStudio, code, renderer } = options;
	const skills = options.skills ?? createSkillLibrary();
	return async (name, rawArgs, signal) => {
		const codeTool = codeHandlers.get(name);
		if (codeTool) {
			const open = await options.openProject();
			if (!open || !isCodeProjectType(open.project.type)) throw new Error(NO_WEBSITE);
			return codeTool(rawArgs, { open, code, renderer, skills, signal, changed: () => options.onFilesChanged?.(open) });
		}
		const tool = toolsByName.get(name);
		if (!tool) throw new Error(`Unknown tool "${name}".`);
		if (name.startsWith("design_")) {
			const open = await options.openProject();
			if (open && open.project.type !== "canvas") throw new Error(DESIGN_NEEDS_CANVAS);
		}
		const parsed = tool.input.safeParse(rawArgs ?? {});
		if (!parsed.success) throw new Error(`Invalid arguments for ${name}: ${issues(parsed.error)}`);
		const args = parsed.data;
		switch (name) {
			case "design_add_image": {
				const { source, ...rest } = args;
				return callStudio(name, { ...rest, data_url: await resolveImage(String(source), signal) }, signal);
			}
			case "find_product_images":
				return findProductImages(String(args.page_url), typeof args.previews === "number" ? args.previews : 4, signal);
			default:
				return callStudio(name, args, signal);
		}
	};
}

function describePreview(p: ImagePreview): string {
	const background =
		p.whiteBorder > 0.85 ? "studio shot on white" : p.whiteBorder > 0.5 ? "mostly light background" : "busy/coloured background";
	return `${p.width}×${p.height}px, ${background}`;
}

async function findProductImages(pageUrl: string, previewCount: number, signal: AbortSignal | undefined): Promise<ToolOutput> {
	const { title, images } = await findPageImages(pageUrl, signal);
	if (!images.length) throw new Error("No usable images found on that page. Try another retailer or the brand's own product page.");
	const count = Math.max(0, Math.min(6, Math.round(previewCount)));
	const previews = await Promise.all(
		images.slice(0, count).map((img) => previewImage(img.url, signal).catch((err: unknown) => toError(err))),
	);
	const shown: ImagePreview[] = [];
	const lines = images.map((img, i) => {
		const p = previews[i];
		let info = "";
		if (p instanceof Error) info = ` (preview failed: ${p.message})`;
		else if (p) {
			shown.push(p);
			info = ` — preview #${shown.length}: ${describePreview(p)}`;
		}
		return `${i + 1}. [${img.source}] ${img.url}${img.alt ? ` alt="${img.alt}"` : ""}${img.width ? ` ~${img.width}w` : ""}${info}`;
	});
	return {
		text: `${title ? `Page: ${title}\n` : ""}Images (best candidates first):\n${lines.join("\n")}`,
		images: shown.map((p) => ({ data: p.data, mimeType: "image/jpeg" })),
	};
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

export { NO_WEBSITE, type OpenProject, typecheck } from "./code.ts";
export { resolveImage } from "./images.ts";
export { extractPageImages, findPageImages } from "./page-images.ts";
export {
	createSkillLibrary,
	DEFAULT_SKILLS_ROOT,
	SKILL_DEMO_FILE,
	type Skill,
	SkillError,
	type SkillFile,
	type SkillLibrary,
	type SkillMeta,
} from "./skills.ts";
