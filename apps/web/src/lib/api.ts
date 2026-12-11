/**
 * Typed client for Vermilion's local server (`packages/workspace` HTTP API). Every response is validated with the
 * workspace schemas; failures throw `ApiRequestError` (code "offline" when the server can't be reached).
 */
import {
	ApiError,
	type CreateProject,
	DevServer,
	FileContent,
	FileList,
	MediaFile,
	PageList,
	Project,
	ProjectFile,
	ProjectList,
	PublishConnection,
	PublishStatus,
	RecentList,
	RendererStatus,
	type SaveDocument,
	ScreenFlow,
	ServerStatus,
	Workspace,
	WorkspaceList,
	type WriteFile,
} from "@design-studio/workspace";
import { z } from "zod";

const DEFAULT_SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:4317";
const OVERRIDE_KEY = "vermilion.serverUrl";

/**
 * `?serverUrl=http://localhost:<port>` (development): talk to another local server. Only plain http on localhost
 * is accepted, so a link can never point the studio at a remote machine.
 */
function localServerOrigin(value: string | null): string | null {
	if (!value) return null;
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== "http:") return null;
	if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return null;
	if (url.username || url.password) return null;
	return url.origin;
}

let resolvedUrl: string | null = null;

/** The local server's origin: `NEXT_PUBLIC_SERVER_URL`, or the `?serverUrl=` override (kept for this tab). */
export function serverUrl(): string {
	if (typeof window === "undefined") return DEFAULT_SERVER_URL.replace(/\/+$/, "");
	if (resolvedUrl) return resolvedUrl;
	let url = localServerOrigin(new URLSearchParams(window.location.search).get("serverUrl"));
	try {
		// Editor and workspace pages are separate page loads: remember the override for this tab.
		if (url) window.sessionStorage.setItem(OVERRIDE_KEY, url);
		else url = localServerOrigin(window.sessionStorage.getItem(OVERRIDE_KEY));
	} catch {
		// Storage blocked: the override only lasts for this page.
	}
	resolvedUrl = (url ?? DEFAULT_SERVER_URL).replace(/\/+$/, "");
	return resolvedUrl;
}

/**
 * The agent WebSocket on the same local server, when a `?serverUrl=` override is active (otherwise undefined,
 * and the engine uses NEXT_PUBLIC_AGENT_URL). Keeps the agent and the workspace API on one server.
 */
export function agentUrlForServerOverride(): string | undefined {
	const url = serverUrl();
	if (url === DEFAULT_SERVER_URL.replace(/\/+$/, "")) return undefined;
	return `${url.replace(/^http:/, "ws:")}/ws`;
}

export type ApiErrorCode = ApiError["code"] | "offline";

export class ApiRequestError extends Error {
	override name = "ApiRequestError";
	constructor(
		readonly code: ApiErrorCode,
		message: string,
		/** HTTP status, 0 when the server couldn't be reached. */
		readonly status: number,
	) {
		super(message);
	}
}

const CODE_BY_STATUS: Record<number, ApiError["code"]> = {
	400: "invalid",
	403: "forbidden",
	404: "not_found",
	409: "conflict",
	413: "too_large",
};

const Ok = z.object({ ok: z.literal(true) });

type Body = { json: unknown } | { blob: Blob };

async function request<T>(method: string, path: string, schema: z.ZodType<T>, body?: Body): Promise<T> {
	const init: RequestInit = { method, headers: { Accept: "application/json" } };
	if (body && "json" in body) {
		init.headers = { Accept: "application/json", "Content-Type": "application/json" };
		init.body = JSON.stringify(body.json);
	} else if (body) {
		init.headers = { Accept: "application/json", "Content-Type": body.blob.type || "application/octet-stream" };
		init.body = body.blob;
	}
	let res: Response;
	try {
		res = await fetch(`${serverUrl()}/api${path}`, init);
	} catch {
		throw new ApiRequestError("offline", `Can't reach Vermilion's local server at ${serverUrl()}.`, 0);
	}
	const data: unknown = await res.json().catch(() => null);
	if (!res.ok) throw responseError(res.status, res.statusText, data);
	const parsed = schema.safeParse(data);
	if (!parsed.success) {
		throw new ApiRequestError(
			"internal",
			"The local server sent a response this studio doesn't understand. Restart `bun run dev`.",
			res.status,
		);
	}
	return parsed.data;
}

/** The error a failed response stands for: the server's own `ApiError`, or one named after its status. */
function responseError(status: number, statusText: string, data: unknown): ApiRequestError {
	const error = ApiError.safeParse(data);
	if (error.success) return new ApiRequestError(error.data.code, error.data.error, status);
	return new ApiRequestError(CODE_BY_STATUS[status] ?? "internal", `The local server answered ${status} ${statusText}.`, status);
}

const seg = (id: string) => encodeURIComponent(id);
const projectPath = (ws: string, p: string) => `/workspaces/${seg(ws)}/projects/${seg(p)}`;

// ---------- Workspaces ----------
export const listWorkspaces = () => request("GET", "/workspaces", WorkspaceList).then((r) => r.workspaces);
export const createWorkspace = (name: string) => request("POST", "/workspaces", Workspace, { json: { name } });
export const renameWorkspace = (ws: string, name: string) => request("PATCH", `/workspaces/${seg(ws)}`, Workspace, { json: { name } });
/** Makes `ws` the current workspace. */
export const openWorkspace = (ws: string) => request("POST", `/workspaces/${seg(ws)}/open`, Workspace);

// ---------- Projects ----------
/** Newest first. */
export const listProjects = (ws: string) => request("GET", `/workspaces/${seg(ws)}/projects`, ProjectList).then((r) => r.projects);
export const createProject = (ws: string, body: CreateProject) =>
	request("POST", `/workspaces/${seg(ws)}/projects`, Project, { json: body });
export const getProject = (ws: string, p: string) => request("GET", projectPath(ws, p), Project);
export const renameProject = (ws: string, p: string, name: string) => request("PATCH", projectPath(ws, p), Project, { json: { name } });
export const duplicateProject = (ws: string, p: string) => request("POST", `${projectPath(ws, p)}/duplicate`, Project);
/** Moves the project folder to the workspace's trash. */
export const deleteProject = (ws: string, p: string) => request("DELETE", projectPath(ws, p), Ok).then(() => undefined);

export const getDocument = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/document`, ProjectFile);
export const saveDocument = (ws: string, p: string, body: SaveDocument) =>
	request("PUT", `${projectPath(ws, p)}/document`, Project, { json: body });
export const saveThumbnail = (ws: string, p: string, png: Blob) =>
	request("PUT", `${projectPath(ws, p)}/thumbnail`, Project, { blob: png });

/** The thumbnail image URL (cache-busted by `thumbnailVersion`), or null when the project has none yet. */
export function thumbnailUrl(project: Project): string | null {
	if (project.thumbnailVersion === 0) return null;
	return `${serverUrl()}/api${projectPath(project.workspaceId, project.id)}/thumbnail?v=${project.thumbnailVersion}`;
}

/** The editor page of a project. */
export const projectHref = (project: Pick<Project, "workspaceId" | "id">) => `/p/${seg(project.workspaceId)}/${seg(project.id)}`;

/** When the project was last opened or edited, whichever is later (ms since the epoch). */
export const lastActive = (project: Project) =>
	Math.max(Date.parse(project.updatedAt), project.openedAt ? Date.parse(project.openedAt) : 0);

// ---------- Code projects (websites and web apps) ----------
/** The project's files (without node_modules, .next, .git), as POSIX paths relative to the project folder. */
export const listFiles = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/files`, FileList).then((r) => r.files);
export const readFile = (ws: string, p: string, path: string) =>
	request("GET", `${projectPath(ws, p)}/files/content?path=${encodeURIComponent(path)}`, FileContent);
/** Writes a text file; a stale `baseUpdatedAt` fails with code "conflict". */
export const writeFile = (ws: string, p: string, body: WriteFile) =>
	request("PUT", `${projectPath(ws, p)}/files/content`, FileContent, { json: body });
/** The site's routes (from app/**\/page.tsx). */
export const listPages = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/pages`, PageList).then((r) => r.pages);
export const getDevServer = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/dev`, DevServer);
/** Installs dependencies if needed and starts the project's dev server; resolves once it runs or failed (can take minutes). */
export const startDevServer = (ws: string, p: string) => request("POST", `${projectPath(ws, p)}/dev/start`, DevServer);
export const stopDevServer = (ws: string, p: string) => request("POST", `${projectPath(ws, p)}/dev/stop`, DevServer);
/** Every screen (page) of the project and the static links between them, read from the source. */
export const getFlow = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/flow`, ScreenFlow);

/** Every image and video under the project's public/ folder. */
export const listMedia = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/media`, z.array(MediaFile));

/**
 * Uploads an image or video into public/images or public/videos (by its type; a taken name gets a "-2" suffix).
 * `onProgress` gets the sent fraction (0..1). `type` overrides the file's own (empty for some extensions);
 * `signal` cancels the upload (rejects with an AbortError).
 */
export function uploadMedia(
	ws: string,
	p: string,
	file: File,
	onProgress: (fraction: number) => void,
	{ type = file.type, signal }: { type?: string; signal?: AbortSignal } = {},
): Promise<MediaFile> {
	const { promise, resolve, reject } = Promise.withResolvers<MediaFile>();
	if (signal?.aborted) {
		reject(new DOMException("The upload was cancelled.", "AbortError"));
		return promise;
	}
	// XMLHttpRequest, not fetch: only it reports upload progress.
	const xhr = new XMLHttpRequest();
	xhr.open("POST", `${serverUrl()}/api${projectPath(ws, p)}/media?name=${encodeURIComponent(file.name)}`);
	xhr.setRequestHeader("Content-Type", type);
	xhr.setRequestHeader("Accept", "application/json");
	xhr.upload.onprogress = (e) => {
		if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
	};
	xhr.onerror = () => reject(new ApiRequestError("offline", `Can't reach Vermilion's local server at ${serverUrl()}.`, 0));
	xhr.onabort = () => reject(new DOMException("The upload was cancelled.", "AbortError"));
	xhr.onload = () => {
		let data: unknown = null;
		try {
			data = JSON.parse(xhr.responseText);
		} catch {
			// Not JSON: the status decides below.
		}
		if (xhr.status < 200 || xhr.status >= 300) {
			reject(responseError(xhr.status, xhr.statusText, data));
			return;
		}
		const parsed = MediaFile.safeParse(data);
		if (parsed.success) resolve(parsed.data);
		else
			reject(
				new ApiRequestError(
					"internal",
					"The local server sent a response this studio doesn't understand. Restart `bun run dev`.",
					xhr.status,
				),
			);
	};
	signal?.addEventListener("abort", () => xhr.abort(), { once: true });
	xhr.send(file);
	return promise;
}

/**
 * Where the studio loads a project file's bytes from (images and videos in the Code view; supports Range requests).
 * Load it with `crossOrigin="anonymous"`: the server refuses requests without the studio's Origin.
 */
export const rawFileUrl = (ws: string, p: string, path: string) =>
	`${serverUrl()}/api${projectPath(ws, p)}/raw?path=${encodeURIComponent(path)}`;

// ---------- Publishing (Vercel) ----------
/** Whether a Vercel token is saved on the local server (the token itself never comes back). */
export const getPublishConnection = () => request("GET", "/publish/vercel", PublishConnection);
/** Checks the token with Vercel and saves it on the local server; fails with Vercel's reason. */
export const connectPublish = (token: string, teamId?: string) =>
	request("PUT", "/publish/vercel", PublishConnection, { json: teamId ? { token, teamId } : { token } });
export const disconnectPublish = () => request("DELETE", "/publish/vercel", PublishConnection);
export const getPublishStatus = (ws: string, p: string) => request("GET", `${projectPath(ws, p)}/publish`, PublishStatus);
/** Starts publishing the project in the background; follow it with `getPublishStatus`. */
export const startPublish = (ws: string, p: string) => request("POST", `${projectPath(ws, p)}/publish`, PublishStatus);
export const cancelPublish = (ws: string, p: string) => request("DELETE", `${projectPath(ws, p)}/publish`, PublishStatus);

// ---------- Skill library ----------
/** A skill of the library (kits/web-motion) as `GET /api/library` lists it. */
export const LibrarySkill = z.object({
	id: z.string(),
	title: z.string(),
	summary: z.string(),
	category: z.string(),
	packages: z.array(z.string()),
	devPackages: z.array(z.string()),
	tags: z.array(z.string()),
	/** The ready prompt "Add to site" puts in the agent's composer. */
	prompt: z.string(),
	/** Reference files; empty for art-direction guides. */
	files: z.array(z.string()),
});
export type LibrarySkill = z.infer<typeof LibrarySkill>;
/** Every skill of the library, in category order. */
export const listLibrary = () => request("GET", "/library", z.object({ skills: z.array(LibrarySkill) })).then((r) => r.skills);

// ---------- Recent & status ----------
export const listRecent = () => request("GET", "/recent", RecentList).then((r) => r.recent);
export const getStatus = () => request("GET", "/status", ServerStatus);
/** Starts downloading the preview browser (the server renders screenshots and thumbnails with it); answers at once. */
export const installRenderer = () => request("POST", "/renderer/install", RendererStatus);
