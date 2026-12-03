/**
 * Workspaces and projects: the shared contract between the studio (browser) and the local server.
 *
 * A workspace is a folder on the user's computer (default `~/Vermilion/<Workspace name>/`). Every project is a
 * subfolder with a `project.json` manifest; a canvas project also has `document.json` (a `@design-studio/document`
 * project file) and `thumbnail.png`. The server owns the disk; the studio talks to it over HTTP on the same
 * port as the agent WebSocket (default http://localhost:4317), and every request and response is validated with
 * these schemas.
 *
 * HTTP API (all JSON, all under `/api`, same origin checks as the WebSocket):
 *
 *   GET    /api/workspaces                         → WorkspaceList
 *   POST   /api/workspaces          CreateWorkspace → Workspace
 *   PATCH  /api/workspaces/:ws      RenameWorkspace → Workspace
 *   POST   /api/workspaces/:ws/open                 → Workspace           (marks it the current workspace)
 *
 *   GET    /api/workspaces/:ws/projects             → ProjectList         (newest first)
 *   POST   /api/workspaces/:ws/projects CreateProject → Project
 *   GET    /api/workspaces/:ws/projects/:p          → Project
 *   PATCH  /api/workspaces/:ws/projects/:p UpdateProject → Project        (rename)
 *   POST   /api/workspaces/:ws/projects/:p/duplicate → Project
 *   DELETE /api/workspaces/:ws/projects/:p          → { ok: true }        (moves the folder to `<workspace>/.trash/`)
 *
 *   GET    /api/workspaces/:ws/projects/:p/document → ProjectFile (from @design-studio/document)
 *   PUT    /api/workspaces/:ws/projects/:p/document  SaveDocument → Project (updates updatedAt; opens it as recent)
 *   GET    /api/workspaces/:ws/projects/:p/thumbnail → image/png (404 when there is none)
 *   PUT    /api/workspaces/:ws/projects/:p/thumbnail  body: image/png bytes (≤ 2 MB) → Project
 *
 *   GET    /api/recent                              → RecentList          (across workspaces, newest first, max 20)
 *   GET    /api/status                              → ServerStatus        (agent shown in the workspace sidebar)
 *
 * Errors: non-2xx with `ApiError` JSON.
 */
import { ProjectFile } from "@design-studio/document";
import { z } from "zod";

export { ProjectFile };

/** Ids are URL-safe slugs chosen by the server (from the name, made unique). */
export const Id = z
	.string()
	.min(1)
	.max(80)
	.regex(/^[a-z0-9][a-z0-9-]*$/);
export type Id = z.infer<typeof Id>;

const Name = z.string().trim().min(1).max(120);
const IsoDate = z.string().datetime({ offset: true });

export const Workspace = z.object({
	id: Id,
	name: Name,
	/** Absolute folder path on the user's computer (shown in the UI, never used by the browser to read files). */
	path: z.string().min(1),
	createdAt: IsoDate,
	/** The workspace the studio opens by default. */
	current: z.boolean(),
});
export type Workspace = z.infer<typeof Workspace>;

export const WorkspaceList = z.object({ workspaces: z.array(Workspace) });
export type WorkspaceList = z.infer<typeof WorkspaceList>;

export const CreateWorkspace = z.object({ name: Name });
export type CreateWorkspace = z.infer<typeof CreateWorkspace>;

export const RenameWorkspace = z.object({ name: Name });
export type RenameWorkspace = z.infer<typeof RenameWorkspace>;

/** Phase 2A ships canvas projects; website and app projects arrive in 2C/2E. */
export const ProjectType = z.enum(["canvas", "website", "app"]);
export type ProjectType = z.infer<typeof ProjectType>;

export const Project = z.object({
	id: Id,
	workspaceId: Id,
	name: Name,
	type: ProjectType,
	/** Artboard size of a canvas project, for the card's aspect ratio. */
	size: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).nullable(),
	createdAt: IsoDate,
	updatedAt: IsoDate,
	/** When the user last opened it (null: never opened). Drives "Recent projects". */
	openedAt: IsoDate.nullable(),
	/** Increments whenever thumbnail.png changes; use it as a cache-buster (`?v=`). 0: no thumbnail yet. */
	thumbnailVersion: z.number().int().nonnegative(),
});
export type Project = z.infer<typeof Project>;

export const ProjectList = z.object({ projects: z.array(Project) });
export type ProjectList = z.infer<typeof ProjectList>;

export const CreateProject = z.object({
	name: Name,
	type: z.literal("canvas"),
	/** Start from this document (import, migration of the browser autosave); otherwise an empty artboard of `size`. */
	document: ProjectFile.optional(),
	size: z.object({ width: z.number().int().min(1).max(20000), height: z.number().int().min(1).max(20000) }).optional(),
	background: z.string().max(2000).optional(),
});
export type CreateProject = z.infer<typeof CreateProject>;

export const UpdateProject = z.object({ name: Name });
export type UpdateProject = z.infer<typeof UpdateProject>;

export const SaveDocument = z.object({
	document: ProjectFile,
	/** The `updatedAt` the client last saw; a stale value gets 409 so two tabs can't silently overwrite each other. */
	baseUpdatedAt: IsoDate.nullable(),
});
export type SaveDocument = z.infer<typeof SaveDocument>;

export const RecentItem = z.object({ project: Project, workspaceName: Name });
export const RecentList = z.object({ recent: z.array(RecentItem) });
export type RecentList = z.infer<typeof RecentList>;

export const ApiError = z.object({
	error: z.string(),
	/** Machine-readable reason, e.g. "not_found", "conflict", "invalid". */
	code: z.enum(["invalid", "not_found", "conflict", "too_large", "forbidden", "internal"]),
});
export type ApiError = z.infer<typeof ApiError>;

export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;

/** Lightweight status for pages that don't run the editor (Home, All projects). */
export const ServerStatus = z.object({
	/** The running agent, or null when none is set up yet. */
	agent: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** e.g. "omp 19.4.1". Empty when no agent runs. */
	harness: z.string(),
	/** Display name of the current model, e.g. "Claude Opus 5.5". */
	model: z.string().nullable(),
	busy: z.boolean(),
	/** Where workspaces live by default, e.g. "C:\\Users\\me\\Vermilion". */
	workspacesRoot: z.string(),
});
export type ServerStatus = z.infer<typeof ServerStatus>;
