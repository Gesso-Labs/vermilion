/* Where the open document is saved: the project's backend (debounced saves and thumbnails) or, when the
   shell opens no project, the browser autosave (IndexedDB); in agent-only mode only the studio settings.
   Attaches S.scheduleSave/saveSettings/saveNow. */
import { createProjectFile, type ProjectFile, primaryArtboard } from "@design-studio/document";
import type { ProjectBackend, ProjectSnapshot, SaveState } from "../api";
import { brandStore, parseBrandKit } from "../brand";
import { S } from "../engine/core";
import * as storage from "../io/browser-storage";
import { studioMode } from "../mode";
import { createStore, jsonEqual } from "../store";
import { withArtboardHtml } from "./document";
import { createAutosaver, createThumbnailer, errorMessage } from "./save-queue";

/** Quiet time after the last edit before the project is saved. */
const PROJECT_SAVE_DELAY_MS = 800;
/** Quiet time after the last edit before the thumbnail is rendered. */
const THUMBNAIL_DELAY_MS = 3000;
const THUMBNAIL_MAX_SIDE = 640;
/** Browser autosave and settings writes. */
const LOCAL_SAVE_DELAY_MS = 400;

const store = createStore<ProjectSnapshot>({ name: null, saveState: "saved", error: null });

function update(patch: Partial<ProjectSnapshot>) {
	const current = store.getSnapshot();
	const next = { ...current, ...patch };
	if (!jsonEqual(next, current)) store.set(next);
}

export const projectState = { getSnapshot: store.getSnapshot, subscribe: store.subscribe };

interface OpenProject {
	backend: ProjectBackend;
	/** The project as it would be saved now (the loaded document with the edited artboard). */
	current(): ProjectFile;
}

let open: OpenProject | null = null;
/** Saves now; rejects when saving fails. Null until the editor started. */
let flushNow: (() => Promise<void>) | null = null;

// Nothing is saved until the editor started (startup then loads the stored document and settings).
S.scheduleSave = () => {};
S.saveSettings = () => {};
S.saveNow = async () => {};

const currentHtml = () => S.history.current ?? S.snapshot();

/** Saves the studio settings (brand kit, panels) to the browser; they aren't part of a project. */
function settingsSaver() {
	const save = () =>
		storage.saveSettings(S.settings).catch((err: unknown) => {
			console.warn("Couldn't save the studio settings", err);
		});
	const debounced = S.debounce(() => void save(), LOCAL_SAVE_DELAY_MS);
	return {
		schedule: debounced,
		now() {
			debounced.cancel();
			return save();
		},
	};
}

/** Applies the settings saved in this browser (an invalid brand kit is dropped) and publishes the brand kit. */
export function restoreSettings(saved: Record<string, unknown> | null) {
	if (saved) Object.assign(S.settings, saved);
	const brand = S.settings.brand == null ? null : parseBrandKit(S.settings.brand);
	if (brand && !brand.ok) console.warn(`Ignored the saved brand kit: ${brand.error}`);
	S.settings.brand = brand?.ok ? brand.kit : null;
	brandStore.replace(S.settings.brand);
}

/** Agent-only mode: there is no document here, only the studio settings (brand kit, agent panel) are saved. */
export function startSettingsSession() {
	const settings = settingsSaver();
	S.saveSettings = settings.schedule;
	S.saveNow = settings.now;
}

/**
 * Project mode: called once the loaded artboard is applied and the history reset. Saves the project
 * through `backend` after edits settle (keeping its other pages) and keeps its thumbnail current. The
 * thumbnail only ever shows saved content: it is scheduled after successful saves and skipped while the
 * design differs from the last saved one (e.g. after a failed save).
 */
export function startProjectSession(backend: ProjectBackend, loaded: ProjectFile) {
	const artboardId = primaryArtboard(loaded).id;
	const current = () => withArtboardHtml(loaded, artboardId, currentHtml(), new Date());
	let savedHtml = S.history.current;
	const thumbnails = createThumbnailer({
		delay: THUMBNAIL_DELAY_MS,
		key: () => (savedHtml !== null && currentHtml() === savedHtml ? savedHtml : null),
		render: () => S.renderThumbnail(THUMBNAIL_MAX_SIDE),
		save: (png) => backend.saveThumbnail(png),
		onError: (err) => console.warn("Couldn't save the project thumbnail", err),
	});
	const saver = createAutosaver({
		read: current,
		save: (doc) => backend.save(doc),
		delay: PROJECT_SAVE_DELAY_MS,
		onChange: (saveState, error) => update({ saveState, error }),
		onSaved(doc) {
			savedHtml = doc.pages.flatMap((p) => p.artboards).find((a) => a.id === artboardId)?.html ?? null;
			thumbnails.changed();
		},
	});
	const settings = settingsSaver();
	let lastHtml = S.history.current;

	S.scheduleSave = () => {
		if (S.history.current === lastHtml) return;
		lastHtml = S.history.current;
		saver.changed();
	};
	S.saveSettings = settings.schedule;
	S.saveNow = async () => {
		await Promise.all([
			settings.now(),
			saver.flush().catch((err: unknown) => {
				console.warn("Couldn't save the project", err);
			}),
		]);
	};
	flushNow = saver.flush;
	open = { backend, current };
	update({ name: backend.name, saveState: "saved", error: null });
	store.subscribe(() => S.invalidate("status"));
	// Projects created elsewhere (new, imported) have no thumbnail until the editor renders one.
	thumbnails.changed();
}

/** Browser mode: autosaves the document and the settings to IndexedDB, as before projects existed. */
export function startBrowserSession() {
	const save = async () => {
		try {
			await storage.saveAutosave(currentHtml(), S.settings);
			update({ saveState: "saved", error: null });
		} catch (err) {
			console.warn("Autosave failed", err);
			update({ saveState: "failed", error: errorMessage(err) });
			throw err;
		}
	};
	const debounced = S.debounce(() => void save().catch(() => {}), LOCAL_SAVE_DELAY_MS);
	S.scheduleSave = debounced;
	S.saveSettings = debounced;
	const flush = () => {
		debounced.cancel();
		return save();
	};
	flushNow = flush;
	S.saveNow = () => flush().catch(() => {});
	store.subscribe(() => S.invalidate("status"));
}

export async function renameProject(name: string): Promise<void> {
	if (studioMode() === "agent-only") throw new Error("This editor runs only the agent panel: rename the project from its own editor.");
	if (!open) throw new Error("No project is open.");
	const trimmed = name.trim();
	if (!trimmed) throw new Error("Project names can't be empty.");
	update({ name: await open.backend.rename(trimmed) });
}

/** Saves now (the project, or the browser autosave); resolves at once before the editor started. */
export function flushProject(): Promise<void> {
	return flushNow ? flushNow() : Promise.resolve();
}

export const isProjectMode = () => open !== null;

/** The open document as a project file: the whole project in project mode, a one-artboard file otherwise. */
export function currentProjectFile(): ProjectFile {
	return open ? open.current() : createProjectFile(S.snapshot());
}

const PROJECT_STATUS: Record<SaveState, string> = {
	saved: "All changes saved",
	saving: "Saving…",
	unsaved: "Unsaved changes",
	failed: "Couldn't save the project: retrying after your next edit",
};

/** The status bar's save text. */
export function saveStatusText(): string {
	const { saveState } = store.getSnapshot();
	if (open) return PROJECT_STATUS[saveState];
	return saveState === "failed" ? "Autosave failed (storage full?): use File › Save project" : "All changes saved";
}
