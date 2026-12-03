/* Project documents the editor saves, and the browser autosave of earlier versions (DOM-free, unit-tested). */
import { createProjectFile, type ProjectFile } from "@design-studio/document";
import { z } from "zod";

/**
 * The project with one artboard's HTML replaced (the one the editor has open); every other page,
 * artboard and field is kept as loaded.
 */
export function withArtboardHtml(project: ProjectFile, artboardId: string, html: string, savedAt: Date): ProjectFile {
	let found = false;
	const pages = project.pages.map((page) => {
		if (!page.artboards.some((a) => a.id === artboardId)) return page;
		found = true;
		return { ...page, artboards: page.artboards.map((a) => (a.id === artboardId ? { ...a, html } : a)) };
	});
	if (!found) throw new Error(`The project has no artboard "${artboardId}".`);
	return { ...project, savedAt: savedAt.toISOString(), pages };
}

/** What the browser autosave stores (IndexedDB, or localStorage in the oldest versions). */
export const SavedState = z.object({
	artboard: z.string(),
	settings: z.record(z.string(), z.unknown()).optional(),
});
export type SavedState = z.infer<typeof SavedState>;

/** The autosave as a saved state, or null when the value isn't one (absent, empty or foreign data). */
export function parseSavedState(value: unknown): SavedState | null {
	const parsed = SavedState.safeParse(value);
	return parsed.success && parsed.data.artboard.trim() ? parsed.data : null;
}

/** Parses the localStorage copy written by the oldest versions; null when absent or unreadable. */
export function parseLegacyLocalStorage(text: string | null): SavedState | null {
	if (!text) return null;
	try {
		return parseSavedState(JSON.parse(text));
	} catch {
		return null;
	}
}

/**
 * The browser autosave as a project file: the IndexedDB copy wins over the localStorage one (the
 * studio removes the latter once it has saved to IndexedDB).
 */
export function autosaveToProjectFile(indexedDbValue: unknown, localStorageText: string | null, savedAt: Date): ProjectFile | null {
	const saved = parseSavedState(indexedDbValue) ?? parseLegacyLocalStorage(localStorageText);
	return saved ? createProjectFile(saved.artboard.trim(), savedAt) : null;
}
