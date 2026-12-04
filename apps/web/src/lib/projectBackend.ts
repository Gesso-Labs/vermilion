import type { ProjectBackend } from "@design-studio/editor-engine";
import type { Project } from "@design-studio/workspace";
import { ApiRequestError, getDocument, renameProject, saveDocument, saveThumbnail } from "./api";

/** Shown when another tab saved the project since this one loaded it. */
export const CONFLICT_MESSAGE = "This project was changed in another tab. Reload to see the latest version.";

/**
 * The editor's load/save target for one project on the local server. Saves carry the `updatedAt` this tab last
 * saw, so a stale tab gets a conflict instead of overwriting newer work.
 */
export function createProjectBackend(project: Project): ProjectBackend {
	const { workspaceId: ws, id } = project;
	let baseUpdatedAt = project.updatedAt;
	return {
		name: project.name,
		load: () => getDocument(ws, id),
		async save(document) {
			try {
				baseUpdatedAt = (await saveDocument(ws, id, { document, baseUpdatedAt })).updatedAt;
			} catch (err) {
				if (err instanceof ApiRequestError && err.code === "conflict") throw new Error(CONFLICT_MESSAGE);
				throw err;
			}
		},
		async saveThumbnail(png) {
			await saveThumbnail(ws, id, png);
		},
		async rename(name) {
			return (await renameProject(ws, id, name)).name;
		},
	};
}
