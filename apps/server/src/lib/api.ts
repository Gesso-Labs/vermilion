/**
 * The `/api` HTTP routes (see `@design-studio/workspace` for the contract): workspaces and projects on disk, plus the
 * agent status for pages that don't run the editor.
 *
 * Only the studio may call them: a request whose Origin isn't an allowed studio origin, or that has no Origin at all,
 * gets 403 before anything runs. Allowed origins are echoed back with `Vary: Origin`; preflights are answered here.
 */
import { describeIssues, type StateMessage } from "@design-studio/protocol";
import {
	type ApiError,
	CreateProject,
	CreateWorkspace,
	MAX_DOCUMENT_BYTES,
	MAX_THUMBNAIL_BYTES,
	RenameWorkspace,
	SaveDocument,
	type ServerStatus,
	UpdateProject,
} from "@design-studio/workspace";
import { WorkspaceError, type WorkspaceStore } from "@design-studio/workspace/server";
import { z } from "zod";

export interface ApiOptions {
	store: WorkspaceStore;
	/** The agent's current state, for `GET /api/status`. */
	status(): ServerStatus;
	isAllowedOrigin(origin: string | null): boolean;
	log?: (line: string) => void;
}

/** The sidebar's agent status from the hub's state: the model by its display name. */
export function statusFromState(state: StateMessage, workspacesRoot: string): ServerStatus {
	const { model } = state;
	return {
		agent: state.agent,
		harness: state.harness,
		model: model ? (state.models.find((m) => m.provider === model.provider && m.id === model.id)?.name ?? model.id) : null,
		busy: state.busy,
		workspacesRoot,
	};
}

/** Bodies without a document: names only. */
const MAX_SMALL_JSON_BYTES = 64 * 1024;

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
	const { store } = options;
	const log = options.log ?? console.error;

	/** Runs the route for `req` and returns its JSON payload, or a ready Response (binary bodies, status codes). */
	async function route(req: Request, parts: string[]): Promise<unknown> {
		const method = req.method;
		const allow = (...methods: string[]) => {
			if (!methods.includes(method)) {
				throw new HttpError("invalid", `${method} isn't supported here.`, 405, { Allow: [...methods, "OPTIONS"].join(", ") });
			}
		};
		const created = (body: unknown) => Response.json(body, { status: 201 });
		const [area, ws, sub, p, action, ...rest] = parts;

		if (area === "status" && parts.length === 1) {
			allow("GET");
			return options.status();
		}
		if (area === "recent" && parts.length === 1) {
			allow("GET");
			return { recent: await store.recent() };
		}
		if (area !== "workspaces" || rest.length) return undefined;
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
			headers.set("Access-Control-Allow-Headers", "Content-Type");
			headers.set("Access-Control-Max-Age", "600");
			return new Response(null, { status: 204, headers });
		}
		const url = new URL(req.url);
		try {
			const result = await route(req, segments(url.pathname).slice(1));
			if (result === undefined) return fail("not_found", `No route for ${req.method} ${url.pathname}.`);
			const response = result instanceof Response ? result : Response.json(result);
			for (const [k, v] of headers) response.headers.set(k, v);
			return response;
		} catch (err) {
			if (err instanceof HttpError) return fail(err.code, err.message, err.status, err.headers);
			if (err instanceof WorkspaceError) return fail(err.code, err.message);
			if (err instanceof z.ZodError) return fail("invalid", describeIssues(err));
			log(`${req.method} ${url.pathname} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
			return fail("internal", "Something went wrong on the server; see its log.");
		}
	};
}
