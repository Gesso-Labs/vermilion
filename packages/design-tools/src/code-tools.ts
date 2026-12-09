/**
 * The code tools: the agent builds website and web app projects (Next.js App Router + Tailwind CSS) with them. They
 * run on the server (see ./server/code.ts) against the project open in the studio tab, never as shell commands (adding
 * packages runs the project's package manager with an argument list of validated package names).
 */
import type { AgentTool } from "@design-studio/agent-core";
import { MAX_PACKAGES, PACKAGE_SPEC } from "@design-studio/code-projects";
import { z } from "zod";

const path = z.string().min(1).max(400).describe('File path relative to the project root, e.g. "app/page.tsx" or "components/Hero.tsx".');
const route = z.string().max(400).regex(/^\//, "Routes start with /");

export const SCREENSHOT_WIDTHS = { min: 320, max: 2560, count: 4, default: [1440, 390] } as const;
export const READ_LIMIT = 2000;

/** Input schema of every code tool, by name. */
export const CODE_TOOL_INPUTS = {
	code_list_files: z.object({}),
	code_read_file: z.object({
		path,
		offset: z.number().int().min(1).max(1_000_000).optional().describe("First line to read, 1-based (default 1)."),
		limit: z.number().int().min(1).max(5000).optional().describe(`How many lines to read (default ${READ_LIMIT}).`),
	}),
	code_write_file: z.object({ path, content: z.string().describe("The complete new file content.") }),
	code_edit_file: z.object({
		path,
		old_string: z.string().min(1).describe("The exact text to replace."),
		new_string: z.string().describe("The text to put in its place (may be empty to delete)."),
		replace_all: z.boolean().optional().describe("Replace every occurrence instead of exactly one (default false)."),
	}),
	code_delete_file: z.object({ path }),
	site_pages: z.object({}),
	site_screenshot: z.object({
		route: route.optional().describe('The page to load, e.g. "/" (default) or "/pricing". A query string or #hash may follow.'),
		widths: z
			.array(z.number().int().min(SCREENSHOT_WIDTHS.min).max(SCREENSHOT_WIDTHS.max))
			.min(1)
			.max(SCREENSHOT_WIDTHS.count)
			.optional()
			.describe("Viewport widths in px (default [1440, 390]). Tablet: 834."),
		full_page: z.boolean().optional().describe("Capture the whole page instead of the first screen (default false)."),
	}),
	site_check: z.object({
		routes: z.array(route).min(1).max(20).optional().describe("Routes to load (default: every page without dynamic segments)."),
	}),
	code_add_media: z.object({
		source: z
			.string()
			.min(1)
			.describe(
				"An http(s) URL of an image or video, a local image file you generated (generate_image), an attachment path from the studio context (.vermilion/attachments/1.png), or an image data URL.",
			),
		name: z.string().min(1).max(100).optional().describe('File name for the site, e.g. "hero-sneaker" (default: from the source).'),
	}),
	code_list_media: z.object({}),
	code_add_package: z.object({
		packages: z
			.array(z.string().regex(PACKAGE_SPEC, "must be an npm package name with an optional @version"))
			.min(1)
			.max(MAX_PACKAGES)
			.describe('npm packages, optionally with a version: ["motion"], ["gsap", "@gsap/react"], ["three", "@react-three/fiber@^9"].'),
		dev: z.boolean().optional().describe("Add them as devDependencies, e.g. @types/three (default false)."),
	}),
} as const;

export type CodeToolName = keyof typeof CODE_TOOL_INPUTS;

export const CODE_TOOLS: AgentTool[] = [
	{
		name: "code_list_files",
		label: "List files",
		description:
			"List the project's files as a tree with their sizes (node_modules, .next and .git are left out). Binary files (images, fonts) are marked; they can't be read.",
		input: CODE_TOOL_INPUTS.code_list_files,
	},
	{
		name: "code_read_file",
		label: "Read file",
		description:
			"Read a text file of the project. Lines come back numbered (`42\\tcontent`); the numbers are not part of the file. Read a file before editing it. For long files, read a window with offset and limit.",
		input: CODE_TOOL_INPUTS.code_read_file,
	},
	{
		name: "code_write_file",
		label: "Write file",
		description:
			"Create a file, or replace a whole file, with the given content. Missing folders are created. Use it for new files and complete rewrites; for changes to an existing file prefer code_edit_file.",
		input: CODE_TOOL_INPUTS.code_write_file,
	},
	{
		name: "code_edit_file",
		label: "Edit file",
		description:
			"Replace an exact piece of text in a file. old_string must match the file exactly, including indentation and line breaks (copy it from code_read_file without the line numbers), and must be unique in the file unless replace_all is true: include enough surrounding lines to make it unique. Fails without changing anything when old_string isn't found or is ambiguous.",
		input: CODE_TOOL_INPUTS.code_edit_file,
	},
	{
		name: "code_delete_file",
		label: "Delete file",
		description: "Delete a file from the project.",
		input: CODE_TOOL_INPUTS.code_delete_file,
	},
	{
		name: "site_pages",
		label: "List pages",
		description: 'List the project\'s pages: each route ("/", "/pricing", "/blog/[slug]") with the app/**/page.tsx file that renders it.',
		input: CODE_TOOL_INPUTS.site_pages,
	},
	{
		name: "site_screenshot",
		label: "Screenshot site",
		description:
			"Look at a page of the running site or app: starts the project's dev server if needed, loads the route in a real browser at each width and returns one image per width, plus the HTTP status and any console errors seen while loading. Use it after every significant change, at mobile (390) and desktop (1440) widths at least, and genuinely examine the images. full_page captures the whole scrollable page (scaled down to fit) instead of the first screen.",
		input: CODE_TOOL_INPUTS.site_screenshot,
	},
	{
		name: "site_check",
		label: "Check site",
		description:
			"Check the project: runs the TypeScript compiler on it (no emit), loads each route and reports its HTTP status, and lists recent errors from the dev server's log. Run it after significant changes and before you finish; fix every error it reports.",
		input: CODE_TOOL_INPUTS.site_check,
	},
	{
		name: "code_add_media",
		label: "Add media",
		description:
			"Save an image or video into the site: images go to public/images/, videos (mp4/webm, from URLs only) to public/videos/, under a clean file name. Returns where the site serves it, the pixel size, and a ready snippet (next/image with the real width and height, or a muted looping <video>). Never hotlink remote URLs in the code; add them with this tool.",
		input: CODE_TOOL_INPUTS.code_add_media,
	},
	{
		name: "code_list_media",
		label: "List media",
		description:
			"List the site's images and videos (everything under public/, including files the user uploaded) with their URL, type, size and pixel dimensions.",
		input: CODE_TOOL_INPUTS.code_list_media,
	},
	{
		name: "code_add_package",
		label: "Add packages",
		description: `Add npm packages to the project (bun add; at most ${MAX_PACKAGES} at a time). The dev server stops while they install and restarts afterwards. Returns the versions now in package.json.`,
		input: CODE_TOOL_INPUTS.code_add_package,
	},
];
