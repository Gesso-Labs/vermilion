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

const CreateCanvasProject = z.object({
	name: Name,
	type: z.literal("canvas"),
	/** Start from this document (import, migration of the browser autosave); otherwise an empty artboard of `size`. */
	document: ProjectFile.optional(),
	size: z.object({ width: z.number().int().min(1).max(20000), height: z.number().int().min(1).max(20000) }).optional(),
	background: z.string().max(2000).optional(),
});

/** Website templates shipped with Vermilion (Next.js App Router + Tailwind CSS v4 + TypeScript). */
export const WebsiteTemplate = z.enum(["landing", "blank"]);
export type WebsiteTemplate = z.infer<typeof WebsiteTemplate>;

const CreateWebsiteProject = z.object({
	name: Name,
	type: z.literal("website"),
	template: WebsiteTemplate,
});

/**
 * Web app templates (same stack as websites, plus client-side state and local data):
 * - "dashboard": an analytics/admin app with a sidebar layout, overview, list and detail screens.
 * - "crm": a small CRM with contacts, deals pipeline (board), deal detail and settings.
 * Both keep data in local JSON seed files + browser storage, so they run with no backend.
 */
export const AppTemplate = z.enum(["dashboard", "crm"]);
export type AppTemplate = z.infer<typeof AppTemplate>;

const CreateAppProject = z.object({
	name: Name,
	type: z.literal("app"),
	template: AppTemplate,
});

export const CreateProject = z.discriminatedUnion("type", [CreateCanvasProject, CreateWebsiteProject, CreateAppProject]);
export type CreateProject = z.infer<typeof CreateProject>;

/** Website and app projects are both code projects (files, pages, dev server, code tools, live events). */
export const isCodeProjectType = (type: ProjectType): type is "website" | "app" => type === "website" || type === "app";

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

/**
 * The preview browser (Chromium) the server renders screenshots and project thumbnails with.
 *
 *   POST /api/renderer/install → RendererStatus (starts the download unless it runs or the browser is there)
 */
export const RendererStatus = z.object({
	/** "missing": not installed, so the agent can't look at sites and cards get no thumbnails. */
	state: z.enum(["ok", "missing", "installing", "failed"]),
	/** While installing: megabytes downloaded so far (null before the first progress report). */
	downloadedMb: z.number().nonnegative().nullable(),
	/** Why the latest install failed. */
	error: z.string().nullable(),
});
export type RendererStatus = z.infer<typeof RendererStatus>;

/** Lightweight status for pages that don't run the editor (Home, All projects). */
export const ServerStatus = z.object({
	/** The running agent, or null when none is set up yet. */
	agent: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** e.g. "omp 19.4.1". Empty when no agent runs. */
	harness: z.string(),
	/** Display name of the current model, e.g. "Claude Opus 5.5". */
	model: z.string().nullable(),
	busy: z.boolean(),
	/** The projects the built-in agent is working in (their cards show "Building…"); empty when it is idle. */
	busyProjects: z.array(z.object({ workspaceId: Id, projectId: Id })),
	renderer: RendererStatus,
	/** Where workspaces live by default, e.g. "C:\\Users\\me\\Vermilion". */
	workspacesRoot: z.string(),
});
export type ServerStatus = z.infer<typeof ServerStatus>;

// ---------- Code projects (websites) ----------
//
//   GET  /api/workspaces/:ws/projects/:p/files                → FileList      (excludes node_modules, .next, .git, .vermilion)
//   GET  /api/workspaces/:ws/projects/:p/files/content?path=  → FileContent   (text files ≤ MAX_TEXT_FILE_BYTES)
//   PUT  /api/workspaces/:ws/projects/:p/files/content WriteFile → FileContent (409 on stale baseUpdatedAt)
//   GET  /api/workspaces/:ws/projects/:p/pages                → PageList      (routes from app/**/page.tsx)
//   GET  /api/workspaces/:ws/projects/:p/dev                  → DevServer
//   POST /api/workspaces/:ws/projects/:p/dev/start            → DevServer     (installs dependencies first if needed)
//   POST /api/workspaces/:ws/projects/:p/dev/stop             → DevServer
//
// Paths are POSIX-style and relative to the project folder; the server rejects absolute paths, `..` segments,
// and anything outside the project after resolving symlinks.

export const ProjectPath = z
	.string()
	.min(1)
	.max(400)
	.refine(
		(p) => !p.startsWith("/") && !/^[a-zA-Z]:/.test(p) && !p.split(/[\\/]/).includes(".."),
		"Must be a relative path inside the project",
	);
export type ProjectPath = z.infer<typeof ProjectPath>;

export const FileEntry = z.object({
	path: ProjectPath,
	size: z.number().int().nonnegative(),
	/** Text files can be opened in the code panel; binaries (images, fonts) can't. */
	text: z.boolean(),
});
export const FileList = z.object({ files: z.array(FileEntry) });
export type FileList = z.infer<typeof FileList>;

export const FileContent = z.object({ path: ProjectPath, content: z.string(), updatedAt: IsoDate });
export type FileContent = z.infer<typeof FileContent>;

export const WriteFile = z.object({ path: ProjectPath, content: z.string(), baseUpdatedAt: IsoDate.nullable() });
export type WriteFile = z.infer<typeof WriteFile>;

export const SitePage = z.object({
	/** URL path, e.g. "/" or "/pricing". Dynamic segments keep their brackets: "/blog/[slug]". */
	route: z.string().startsWith("/"),
	/** The page file, e.g. "app/pricing/page.tsx". */
	file: ProjectPath,
});
export const PageList = z.object({ pages: z.array(SitePage) });
export type PageList = z.infer<typeof PageList>;

export const DevServer = z.object({
	state: z.enum(["stopped", "installing", "starting", "running", "failed"]),
	/** The project's own dev server, e.g. "http://localhost:4510". Set while running. */
	url: z.string().url().nullable(),
	error: z.string().nullable(),
	/** The last lines of install/dev output, for the UI's log drawer. */
	log: z.array(z.string()).max(200),
});
export type DevServer = z.infer<typeof DevServer>;

export const MAX_TEXT_FILE_BYTES = 1024 * 1024;
// ---------- Screen flows (code projects) ----------
//
//   GET /api/workspaces/:ws/projects/:p/flow → ScreenFlow
//
// Every page (route) is a screen; links between screens come from the source: <Link href="/x">, <a href="/x">,
// router.push("/x") and redirect("/x") with static string targets. Dynamic routes keep their brackets.

export const ScreenLink = z.object({
	from: z.string().startsWith("/"),
	to: z.string().startsWith("/"),
	/** The link's visible label when static text, e.g. "View deal". */
	label: z.string().nullable(),
	/** Where the link is, e.g. "components/sidebar.tsx:24". */
	at: z.string(),
});
export const ScreenFlow = z.object({
	screens: z.array(z.object({ route: z.string().startsWith("/"), file: ProjectPath, title: z.string().nullable() })),
	links: z.array(ScreenLink),
});
export type ScreenFlow = z.infer<typeof ScreenFlow>;

// ---------- Media (code projects) ----------
//
// Images and videos live in the project's `public/images/` and `public/videos/` folders, so the site serves them at
// `/images/<name>` and `/videos/<name>` (use `next/image` for images, `<video>` for videos).
//
//   GET    /api/workspaces/:ws/projects/:p/media             → MediaFile[] (every image/video under public/)
//   POST   /api/workspaces/:ws/projects/:p/media?name=<file>  raw body (Content-Type: the file's type) → MediaFile
//          Saved into public/images or public/videos by type; an existing name gets a "-2", "-3"… suffix.
//   GET    /api/workspaces/:ws/projects/:p/raw?path=<ProjectPath> → the file's bytes with its Content-Type
//          (any project file up to MAX_VIDEO_BYTES; used by the Code view to show images and videos).
//
// Prompt attachments: in a code project the server also saves the images attached to a prompt as
// `.vermilion/attachments/<n>.<ext>` and names those paths in the prompt context, so the agent can place them in the
// site with `code_add_media`.

export const IMAGE_TYPES = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/avif": "avif",
	"image/gif": "gif",
	"image/svg+xml": "svg",
} as const;
export const VIDEO_TYPES = { "video/mp4": "mp4", "video/webm": "webm" } as const;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export const MediaFile = z.object({
	/** Project-relative path, e.g. "public/videos/hero.mp4". */
	path: ProjectPath,
	/** Where the running site serves it, e.g. "/videos/hero.mp4". */
	url: z.string().startsWith("/"),
	kind: z.enum(["image", "video"]),
	type: z.string(),
	bytes: z.number().int().nonnegative(),
	/** Pixel size for raster images (read from the file header); null for SVG and video. */
	width: z.number().int().positive().nullable(),
	height: z.number().int().positive().nullable(),
});
export type MediaFile = z.infer<typeof MediaFile>;

// ---------- Publishing (code projects) ----------
//
//   GET    /api/publish/vercel                     → PublishConnection   (whether a Vercel token is saved; never the token)
//   PUT    /api/publish/vercel  ConnectPublish      → PublishConnection   (checks the token with Vercel first; 400 when it fails)
//   DELETE /api/publish/vercel                     → PublishConnection   (forgets the token)
//
//   GET    /api/workspaces/:ws/projects/:p/publish → PublishStatus
//   POST   /api/workspaces/:ws/projects/:p/publish → PublishStatus       (starts publishing; 409 while one runs)
//   DELETE /api/workspaces/:ws/projects/:p/publish → PublishStatus       (cancels the running publish)
//
// The token is saved in the server's settings file (VERMILION_CONFIG) and only ever sent to Vercel. A project's site
// (its name on Vercel, address and last deployment) is remembered in `.vermilion/deploy.json`, so publishing again
// updates the same site.

export const PublishConnection = z.object({
	/** A Vercel token is saved on this computer. */
	set: z.boolean(),
	/** The account it belongs to, e.g. "Ada Lovelace". */
	user: z.string().nullable(),
	/** The team it deploys to; null: the account itself. */
	team: z.string().nullable(),
});
export type PublishConnection = z.infer<typeof PublishConnection>;

export const ConnectPublish = z.object({
	token: z.string().trim().min(1).max(512),
	/** Deploy to this Vercel team (its Team ID) instead of the personal account. */
	teamId: z.string().trim().min(1).max(100).optional(),
});
export type ConnectPublish = z.infer<typeof ConnectPublish>;

export const PublishStatus = z.object({
	/** checking: the pre-flight type check; uploading: sending files; building: Vercel builds the site. */
	state: z.enum(["idle", "checking", "uploading", "building", "ready", "error"]),
	/** While uploading: files sent of those Vercel didn't have. */
	upload: z.object({ done: z.number().int().nonnegative(), total: z.number().int().nonnegative() }).nullable(),
	/** The site's name on Vercel (stable per project). */
	name: z.string(),
	/** Where the site is live (from the last successful publish). */
	url: z.string().url().nullable(),
	/** The latest deployment's page on Vercel. */
	inspectUrl: z.string().url().nullable(),
	publishedAt: IsoDate.nullable(),
	/** The project's files differ from what's live (always true before the first publish). */
	changed: z.boolean(),
	/** What a publish uploads: files and bytes (without node_modules, .next, .env* and what .gitignore excludes). */
	files: z.object({ count: z.number().int().nonnegative(), bytes: z.number().int().nonnegative() }).nullable(),
	/** Why the last publish failed; detail: the first lines of the build error. */
	error: z.object({ code: z.string(), message: z.string(), detail: z.string().nullable() }).nullable(),
	/** Things worth knowing that didn't stop it: type errors found before uploading, `.env` files left out. */
	warnings: z.array(z.string()),
	/** The latest publish's build output. */
	log: z.array(z.string()).max(400),
});
export type PublishStatus = z.infer<typeof PublishStatus>;
