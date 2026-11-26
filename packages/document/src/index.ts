/**
 * The Design Studio project file format (`*.studio.json`).
 *
 * Version 2 stores pages of artboards, so a project can grow to many pages and frames (sites, decks,
 * ad sets). Older files are migrated when read; files from a newer version are rejected with a clear
 * message instead of being half-loaded.
 */
import { z } from "zod";

export const PROJECT_FORMAT = "design-studio";
export const PROJECT_VERSION = 2;

export const Artboard = z.object({
	id: z.string().min(1),
	/** The artboard element's outer HTML: `<div id="artboard" …>…layers…</div>`. */
	html: z.string().min(1),
});
export type Artboard = z.infer<typeof Artboard>;

export const Page = z.object({
	id: z.string().min(1),
	name: z.string(),
	artboards: z.array(Artboard).min(1),
});
export type Page = z.infer<typeof Page>;

export const ProjectFile = z.object({
	format: z.literal(PROJECT_FORMAT),
	version: z.literal(PROJECT_VERSION),
	name: z.string(),
	savedAt: z.string(),
	pages: z.array(Page).min(1),
});
export type ProjectFile = z.infer<typeof ProjectFile>;

/** Version 1: a single artboard. */
const ProjectFileV1 = z.object({
	app: z.literal(PROJECT_FORMAT),
	version: z.literal(1),
	savedAt: z.string().optional(),
	artboard: z.string().min(1),
});

export class ProjectFormatError extends Error {
	override name = "ProjectFormatError";
}

/** Reads `data-name` from an artboard's opening tag, so migrated files keep their name. */
function artboardName(html: string): string {
	const open = /^\s*<div\b[^>]*>/i.exec(html)?.[0] ?? "";
	const name = /\sdata-name\s*=\s*"([^"]*)"/i.exec(open)?.[1];
	return name ? name.replace(/&quot;/g, '"').replace(/&amp;/g, "&") : "Untitled";
}

export function createProjectFile(artboardHtml: string, savedAt = new Date()): ProjectFile {
	return {
		format: PROJECT_FORMAT,
		version: PROJECT_VERSION,
		name: artboardName(artboardHtml),
		savedAt: savedAt.toISOString(),
		pages: [{ id: "page-1", name: "Page 1", artboards: [{ id: "artboard-1", html: artboardHtml }] }],
	};
}

/** Validates any supported project file (parsed JSON) and returns it in the current format. */
export function parseProjectFile(data: unknown): ProjectFile {
	if (!data || typeof data !== "object") throw new ProjectFormatError("This file isn't a Design Studio project.");
	const version = "version" in data ? data.version : undefined;
	if (typeof version === "number" && version > PROJECT_VERSION) {
		throw new ProjectFormatError(`This project was saved by a newer Design Studio (format ${version}). Update the studio to open it.`);
	}
	const v1 = ProjectFileV1.safeParse(data);
	if (v1.success) return { ...createProjectFile(v1.data.artboard), savedAt: v1.data.savedAt ?? new Date(0).toISOString() };
	const v2 = ProjectFile.safeParse(data);
	if (v2.success) return v2.data;
	const issue = v2.error.issues[0];
	throw new ProjectFormatError(`This file isn't a valid Design Studio project (${issue?.path.join(".") || "file"}: ${issue?.message}).`);
}

/** The artboard the single-artboard editor opens: the first one of the first page. */
export function primaryArtboard(project: ProjectFile): Artboard {
	return project.pages[0].artboards[0];
}
