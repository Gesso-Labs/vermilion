/**
 * The `/api` HTTP routes (see `@design-studio/workspace` for the contract): workspaces and projects on disk, the code
 * of website and web app projects (files, pages, screen flow, media, raw bytes) and their dev servers, plus the agent
 * status for pages that don't run the editor.
 *
 * Only the studio may call them: a request whose Origin isn't an allowed studio origin, or that has no Origin at all,
 * gets 403 before anything runs. Allowed origins are echoed back with `Vary: Origin`; preflights are answered here.
 */
import { CodeProjectError, type CodeProjects, type RawFile } from "@design-studio/code-projects";
import type { SkillLibrary } from "@design-studio/design-tools/server";
import { describeIssues, type StateMessage } from "@design-studio/protocol";
import {
	type ApiError,
	ConnectPublish,
	CreateProject,
	CreateWorkspace,
	IMAGE_TYPES,
	isCodeProjectType,
	MAX_DOCUMENT_BYTES,
	MAX_IMAGE_BYTES,
	MAX_TEXT_FILE_BYTES,
	MAX_THUMBNAIL_BYTES,
	MAX_VIDEO_BYTES,
	RenameWorkspace,
	type RendererStatus,
	SaveDocument,
	type ServerStatus,
	UpdateProject,
	VIDEO_TYPES,
	WriteFile,
} from "@design-studio/workspace";
import { WorkspaceError, type WorkspaceStore } from "@design-studio/workspace/server";
import { z } from "zod";
import type { Publisher } from "./publish.ts";

export interface ApiOptions {
	store: WorkspaceStore;
	/** Code projects (websites and web apps): files, pages, screen flows and dev servers. */
	code: CodeProjects;
	/** The agent's current state, for `GET /api/status`. */
	status(): ServerStatus;
	/** Starts installing the preview browser (`POST /api/renderer/install`); a no-op while it installs or once it's there. */
	installRenderer(): RendererStatus;
	/** Publishing code projects to Vercel, and the saved Vercel token (`/api/publish/vercel`). */
	publish: Publisher;
	/** The skill library (`GET /api/library`), for the website editor's Library panel. */
	skills: SkillLibrary;
	isAllowedOrigin(origin: string | null): boolean;
	log?: (line: string) => void;
}

/** What `/api/status` adds to the hub's state: the projects with a run in progress and the preview browser. */
export interface StatusExtras {
	busyProjects: ServerStatus["busyProjects"];
	renderer: RendererStatus;
}

/** The sidebar's agent status from the hub's state: the model by its display name. */
export function statusFromState(state: StateMessage, workspacesRoot: string, extras: StatusExtras): ServerStatus {
	const { model } = state;
	return {
		agent: state.agent,
		harness: state.harness,
		model: model ? (state.models.find((m) => m.provider === model.provider && m.id === model.id)?.name ?? model.id) : null,
		busy: state.busy,
		busyProjects: extras.busyProjects,
		renderer: extras.renderer,
		workspacesRoot,
	};
}

/** Bodies without a document: names only. */
const MAX_SMALL_JSON_BYTES = 64 * 1024;
/** A file write: the text (≤ MAX_TEXT_FILE_BYTES as UTF-8) may grow up to 6× when JSON-escaped. */
const MAX_WRITE_FILE_BYTES = 6 * MAX_TEXT_FILE_BYTES + MAX_SMALL_JSON_BYTES;

const STATUS: Record<ApiError["code"], number> = {
	invalid: 400,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
	too_large: 413,
	internal: 500,
};

const METHODS = "GET, POST, PUT, PATCH, DELETE, OPTIONS";

class HttpError extends WorkspaceError {
	constructor(
		code: ApiError["code"],
		message: string,
		readonly status = STATUS[code],
		readonly headers: Record<string, string> = {},
	) {
		super(code, message);
	}
}

/** Reads the body, refusing more than `limit` bytes even when Content-Length is missing or wrong. */
async function readBody(req: Request, limit: number): Promise<Uint8Array> {
	const tooLarge = () => new HttpError("too_large", `The request body is limited to ${limit} bytes.`);
	if (Number(req.headers.get("content-length") ?? 0) > limit) throw tooLarge();
	if (!req.body) return new Uint8Array();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of req.body) {
		size += chunk.length;
		if (size > limit) throw tooLarge();
		chunks.push(chunk);
	}
	const body = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.length;
	}
	return body;
}

/**
 * A project file's bytes: the whole file, or the one byte range a `Range` header asks for (video elements seek with
 * them). Other range forms are ignored, as HTTP allows. Never run as a page: an SVG or HTML file opened from here
 * can't execute scripts.
 */
function serveRaw(req: Request, raw: RawFile): Response {
	const size = raw.file.size;
	const headers: Record<string, string> = {
		"Content-Type": raw.type,
		"Accept-Ranges": "bytes",
		"Access-Control-Expose-Headers": "Accept-Ranges, Content-Length, Content-Range",
		"X-Content-Type-Options": "nosniff",
		"Content-Security-Policy": "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
	};
	const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range")?.trim() ?? "");
	if (!range || (!range[1] && !range[2])) return new Response(raw.file, { headers });
	const [, from = "", to = ""] = range;
	const start = from ? Number(from) : Math.max(0, size - Number(to));
	const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
	if (start >= size || start > end) {
		return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
	}
	return new Response(raw.file.slice(start, end + 1), {
		status: 206,
		headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}` },
	});
}

/** The upload limit for a media type, or null when it isn't one the site can hold. */
function mediaLimit(type: string): number | null {
	if (Object.hasOwn(IMAGE_TYPES, type)) return MAX_IMAGE_BYTES;
	if (Object.hasOwn(VIDEO_TYPES, type)) return MAX_VIDEO_BYTES;
	return null;
}

async function readJson<T>(req: Request, schema: z.ZodType<T>, limit: number): Promise<T> {
	const text = new TextDecoder().decode(await readBody(req, limit));
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		throw new HttpError("invalid", "The request body must be JSON.");
	}
	const parsed = schema.safeParse(json);
	if (!parsed.success) throw new HttpError("invalid", `Invalid request: ${describeIssues(parsed.error)}`);
	return parsed.data;
}

function segments(pathname: string): string[] {
	try {
		return pathname.split("/").filter(Boolean).map(decodeURIComponent);
	} catch {
		throw new HttpError("invalid", "The URL is malformed.");
	}
}

export function createApiHandler(options: ApiOptions): (req: Request) => Promise<Response> {
	const { store, code } = options;
	const log = options.log ?? console.error;

	/** The folder of a code project (website or web app); canvas projects have no code routes. */
	async function codeFolder(ws: string, p: string): Promise<string> {
		const { dir, project } = await store.projectFolder(ws, p);
		if (!isCodeProjectType(project.type)) throw new HttpError("invalid", `"${project.name}" isn't a website or web app project.`);
		return dir;
	}

	/** Runs the route for `req` and returns its JSON payload, or a ready Response (binary bodies, status codes). */
	async function route(req: Request, url: URL, parts: string[]): Promise<unknown> {
		const method = req.method;
		const allow = (...methods: string[]) => {
			if (!methods.includes(method)) {
				throw new HttpError("invalid", `${method} isn't supported here.`, 405, { Allow: [...methods, "OPTIONS"].join(", ") });
			}
		};
		const created = (body: unknown) => Response.json(body, { status: 201 });
		const [area, ws, sub, p, action, ...rest] = parts;
		// Only the code routes go deeper than /projects/:p/:action (files/content, dev/start, dev/stop).
		const [detail, ...beyond] = rest;

		if (area === "status" && parts.length === 1) {
			allow("GET");
			return options.status();
		}
		if (area === "renderer" && ws === "install" && parts.length === 2) {
			allow("POST");
			return options.installRenderer();
		}
		if (area === "library" && parts.length === 1) {
			allow("GET");
			return { skills: await options.skills.list() };
		}
		if (area === "recent" && parts.length === 1) {
			allow("GET");
			return { recent: await store.recent() };
		}
		if (area === "publish" && ws === "vercel" && parts.length === 2) {
			allow("GET", "PUT", "DELETE");
			if (method === "GET") return options.publish.connection();
			if (method === "PUT") return options.publish.connect(await readJson(req, ConnectPublish, MAX_SMALL_JSON_BYTES));
			return options.publish.disconnect();
		}
		if (area !== "workspaces" || beyond.length || (detail !== undefined && action !== "files" && action !== "dev")) return undefined;
		if (ws === undefined) {
			allow("GET", "POST");
			if (method === "GET") return { workspaces: await store.listWorkspaces() };
			return created(await store.createWorkspace(await readJson(req, CreateWorkspace, MAX_SMALL_JSON_BYTES)));
		}
		if (sub === undefined) {
			allow("PATCH");
			return store.renameWorkspace(ws, await readJson(req, RenameWorkspace, MAX_SMALL_JSON_BYTES));
		}
		if (sub === "open" && p === undefined) {
			allow("POST");
			return store.openWorkspace(ws);
		}
		if (sub !== "projects") return undefined;
		if (p === undefined) {
			allow("GET", "POST");
			if (method === "GET") return { projects: await store.listProjects(ws) };
			return created(await store.createProject(ws, await readJson(req, CreateProject, MAX_DOCUMENT_BYTES)));
		}
		switch (action) {
			case undefined:
				allow("GET", "PATCH", "DELETE");
				if (method === "GET") return store.getProject(ws, p);
				if (method === "PATCH") return store.renameProject(ws, p, await readJson(req, UpdateProject, MAX_SMALL_JSON_BYTES));
				{
					// A running dev server holds the folder open (Windows can't move it) and would outlive its project.
					const { dir, project } = await store.projectFolder(ws, p);
					if (isCodeProjectType(project.type)) {
						await code.dev.stop(dir);
						await options.publish.cancel(project, dir);
					}
				}
				await store.deleteProject(ws, p);
				return { ok: true };
			case "duplicate":
				allow("POST");
				return created(await store.duplicateProject(ws, p));
			case "document":
				allow("GET", "PUT");
				if (method === "GET") return store.readDocument(ws, p);
				return store.saveDocument(ws, p, await readJson(req, SaveDocument, MAX_DOCUMENT_BYTES));
			case "thumbnail":
				allow("GET", "PUT");
				if (method === "GET") {
					const png = await store.readThumbnail(ws, p);
					return new Response(png, { headers: { "Content-Type": "image/png" } });
				}
				return store.writeThumbnail(ws, p, await readBody(req, MAX_THUMBNAIL_BYTES));
			case "files": {
				if (detail === undefined) {
					allow("GET");
					return code.listFiles(await codeFolder(ws, p));
				}
				if (detail !== "content") return undefined;
				allow("GET", "PUT");
				if (method === "GET") {
					const file = url.searchParams.get("path");
					if (!file) throw new HttpError("invalid", "Name the file with ?path=.");
					return code.readFile(await codeFolder(ws, p), file);
				}
				const dir = await codeFolder(ws, p);
				const written = await code.writeFile(dir, await readJson(req, WriteFile, MAX_WRITE_FILE_BYTES), "user");
				await store.touchProject(ws, p, "edited");
				return written;
			}
			case "pages":
				allow("GET");
				return code.listPages(await codeFolder(ws, p));
			case "flow":
				allow("GET");
				return code.listFlow(await codeFolder(ws, p));
			case "media": {
				allow("GET", "POST");
				const dir = await codeFolder(ws, p);
				if (method === "GET") return code.listMedia(dir);
				const name = url.searchParams.get("name");
				if (!name) throw new HttpError("invalid", "Name the file with ?name=.");
				const type = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
				const limit = mediaLimit(type);
				if (limit === null) {
					const types = [...Object.keys(IMAGE_TYPES), ...Object.keys(VIDEO_TYPES)].join(", ");
					throw new HttpError("invalid", `Send the file with its Content-Type: one of ${types}.`);
				}
				const media = await code.saveMedia(dir, name, await readBody(req, limit), type, "user");
				await store.touchProject(ws, p, "edited");
				return created(media);
			}
			case "publish": {
				allow("GET", "POST", "DELETE");
				const { dir, project } = await store.projectFolder(ws, p);
				if (!isCodeProjectType(project.type)) throw new HttpError("invalid", `"${project.name}" isn't a website or web app project.`);
				if (method === "GET") return options.publish.status(project, dir);
				if (method === "POST") return options.publish.start(project, dir);
				return options.publish.cancel(project, dir);
			}
			case "raw": {
				allow("GET");
				const file = url.searchParams.get("path");
				if (!file) throw new HttpError("invalid", "Name the file with ?path=.");
				return serveRaw(req, await code.rawFile(await codeFolder(ws, p), file));
			}
			case "dev":
				if (detail === undefined) {
					allow("GET");
					return code.dev.status(await codeFolder(ws, p));
				}
				if (detail === "start") {
					allow("POST");
					const dir = await codeFolder(ws, p);
					// The editor starts the dev server when it opens the project: that counts as opening it (Recent).
					await store.touchProject(ws, p, "opened");
					return code.dev.start(dir);
				}
				if (detail === "stop") {
					allow("POST");
					return code.dev.stop(await codeFolder(ws, p));
				}
				return undefined;
			default:
				return undefined;
		}
	}

	return async (req) => {
		const origin = req.headers.get("origin");
		const headers = new Headers({ Vary: "Origin", "Cache-Control": "no-store" });
		const fail = (code: ApiError["code"], error: string, status = STATUS[code], extra: Record<string, string> = {}) => {
			for (const [k, v] of Object.entries(extra)) headers.set(k, v);
			return Response.json({ error, code } satisfies ApiError, { status, headers });
		};
		if (!options.isAllowedOrigin(origin)) {
			return fail("forbidden", origin ? `The origin ${origin} may not use this server.` : "Only the Vermilion studio may use this API.");
		}
		if (origin) headers.set("Access-Control-Allow-Origin", origin);
		if (req.method === "OPTIONS") {
			headers.append("Vary", "Access-Control-Request-Method, Access-Control-Request-Headers");
			headers.set("Access-Control-Allow-Methods", METHODS);
			headers.set("Access-Control-Allow-Headers", "Content-Type, Range");
			headers.set("Access-Control-Max-Age", "600");
			return new Response(null, { status: 204, headers });
		}
		const url = new URL(req.url);
		try {
			const result = await route(req, url, segments(url.pathname).slice(1));
			if (result === undefined) return fail("not_found", `No route for ${req.method} ${url.pathname}.`);
			const response = result instanceof Response ? result : Response.json(result);
			for (const [k, v] of headers) response.headers.set(k, v);
			return response;
		} catch (err) {
			if (err instanceof HttpError) return fail(err.code, err.message, err.status, err.headers);
			if (err instanceof CodeProjectError) return fail(err.code, err.message);
			if (err instanceof WorkspaceError) return fail(err.code, err.message);
			if (err instanceof z.ZodError) return fail("invalid", describeIssues(err));
			log(`${req.method} ${url.pathname} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
			return fail("internal", "Something went wrong on the server; see its log.");
		}
	};
}
