/**
 * Publishes a project to Vercel over its REST API (no CLI):
 *
 *   POST  /v13/deployments           with every file's SHA-1; Vercel answers `missing_files` with the ones it lacks
 *   POST  /v2/files                  each missing file (x-vercel-digest), then the deployment again
 *   GET   /v13/deployments/:id       polled until READY, ERROR or CANCELED
 *   GET   /v3/deployments/:id/events the build log, read alongside
 *   PATCH /v12/deployments/:id/cancel when the deploy is aborted
 *
 * Deployments go to production (`target: "production"`), so the site keeps one address, and name their Vercel project
 * by id once known, so publishing again updates the same site. The token is only ever sent to Vercel.
 */
import { z } from "zod";
import { DeployError } from "./errors.ts";
import { collectFiles, type DeployFile, filesProblem } from "./files.ts";
import type { DeployAccount, DeployOptions, DeployProvider, DeployResult } from "./provider.ts";

export const VERCEL_API_URL = "https://api.vercel.com";
/** Where a user creates a token. */
export const VERCEL_TOKENS_URL = "https://vercel.com/account/tokens";

/** The part of `fetch` the provider uses (tests pass a fake API). */
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface VercelOptions {
	token: string;
	/** Deploy to this team instead of the token owner's personal account. */
	teamId?: string | undefined;
	/** Another API origin (tests; `VERCEL_API_URL` on the server). */
	apiUrl?: string | undefined;
	fetch?: Fetch | undefined;
	/** How often the deployment's state and log are read while it builds. Default 2 s. */
	pollMs?: number | undefined;
	/** The first wait before retrying a failed request; it doubles each time. Default 800 ms. */
	retryMs?: number | undefined;
	/** The longest a build is waited for. Default 30 min (Vercel stops builds at 45). */
	buildTimeoutMs?: number | undefined;
}

const UPLOAD_CONCURRENCY = 6;
/** Tries per request when Vercel answers 429/5xx or can't be reached. */
const ATTEMPTS = 4;
/** A rate limit that lifts within this long is waited out; a longer one fails with when to try again. */
const MAX_RETRY_WAIT_MS = 15_000;
/** The lines of a failed build shown as its error. */
const ERROR_LINES = 12;
/** How long a READY deployment is given to get its production address. */
const ALIAS_POLLS = 5;

const ErrorBody = z.object({
	error: z.object({
		code: z.string().optional(),
		message: z.string().optional(),
		invalidToken: z.boolean().optional(),
		missing: z.array(z.string()).optional(),
		limit: z.object({ reset: z.number().optional() }).optional(),
	}),
});
type VercelError = z.infer<typeof ErrorBody>["error"];

const Deployment = z.object({
	id: z.string().min(1),
	/** The deployment's own host name, without a protocol. */
	url: z.string().nullish(),
	inspectorUrl: z.string().nullish(),
	projectId: z.string().nullish(),
	readyState: z.string().nullish(),
	status: z.string().nullish(),
	/** The production host names it serves once assigned. */
	alias: z.array(z.string()).nullish(),
	aliasAssigned: z.union([z.boolean(), z.number()]).nullish(),
	errorMessage: z.string().nullish(),
});
type Deployment = z.infer<typeof Deployment>;

const User = z.object({ user: z.object({ username: z.string().nullish(), name: z.string().nullish(), email: z.string().nullish() }) });
const Team = z.object({ name: z.string().nullish(), slug: z.string().nullish() });

/** A build log event: Vercel sends its fields either at the top or under `payload`. */
const LogFields = z.object({ id: z.string().optional(), text: z.string().optional(), date: z.number().optional() });
const LogEvent = LogFields.extend({ type: z.string(), created: z.number().optional(), payload: LogFields.optional() });
const LOG_TYPES: ReadonlySet<string> = new Set(["command", "stdout", "stderr", "fatal"]);

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");
const ERROR_LINE = /\b(error|failed to compile|module not found|cannot find)\b|⨯/i;

/** The first error of a build log with the lines after it, or null when no line looks like one. */
export function firstBuildError(lines: readonly string[]): string | null {
	const at = lines.findIndex((line) => ERROR_LINE.test(line));
	return at === -1 ? null : lines.slice(at, at + ERROR_LINES).join("\n");
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
	const { promise, resolve, reject } = Promise.withResolvers<void>();
	if (signal?.aborted) {
		reject(canceled());
		return promise;
	}
	const onAbort = () => {
		clearTimeout(timer);
		reject(canceled());
	};
	const timer = setTimeout(() => {
		signal?.removeEventListener("abort", onAbort);
		resolve();
	}, ms);
	signal?.addEventListener("abort", onAbort, { once: true });
	return promise;
}

const canceled = () => new DeployError("canceled", "Publishing was cancelled.");

/** "in about 20 minutes" for a rate limit's reset time (seconds since the epoch). */
function retryWhen(reset: number | undefined): string {
	if (!reset) return "later";
	const minutes = Math.ceil((reset * 1000 - Date.now()) / 60_000);
	if (minutes <= 1) return "in a minute";
	if (minutes < 90) return `in about ${minutes} minutes`;
	const hours = Math.round(minutes / 60);
	return hours < 36 ? `in about ${hours} hours` : `in about ${Math.round(hours / 24)} days`;
}

/** The address visitors use: a custom domain when the project has one, else its shortest vercel.app name. */
function liveUrl(deployment: Deployment): string | null {
	const aliases = deployment.alias ?? [];
	const custom = aliases.find((host) => !host.endsWith(".vercel.app"));
	const host = custom ?? [...aliases].sort((a, b) => a.length - b.length)[0] ?? deployment.url;
	return host ? `https://${host.replace(/^https?:\/\//, "")}` : null;
}

export function createVercelProvider(options: VercelOptions): DeployProvider {
	const api = (options.apiUrl ?? VERCEL_API_URL).replace(/\/+$/, "");
	const doFetch: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
	const pollMs = options.pollMs ?? 2000;
	const buildTimeoutMs = options.buildTimeoutMs ?? 30 * 60_000;
	const retryMs = options.retryMs ?? 800;
	const { token, teamId } = options;

	/** One API request, retried while Vercel is unreachable, failing (5xx) or briefly rate limited. Returns any other answer. */
	async function call(
		method: string,
		path: string,
		init: {
			query?: Record<string, string>;
			headers?: Record<string, string>;
			body?: () => string | Blob;
			signal?: AbortSignal | undefined;
		} = {},
	): Promise<Response> {
		const query = new URLSearchParams({ ...init.query, ...(teamId ? { teamId } : {}) }).toString();
		const url = `${api}${path}${query ? `?${query}` : ""}`;
		for (let attempt = 1; ; attempt++) {
			let res: Response;
			try {
				res = await doFetch(url, {
					method,
					headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...init.headers },
					...(init.body ? { body: init.body() } : {}),
					...(init.signal ? { signal: init.signal } : {}),
				});
			} catch {
				if (init.signal?.aborted) throw canceled();
				if (attempt >= ATTEMPTS) {
					throw new DeployError("network", "Couldn't reach Vercel. Check your internet connection and try again.");
				}
				await sleep(retryMs * 2 ** (attempt - 1), init.signal);
				continue;
			}
			if ((res.status !== 429 && res.status < 500) || attempt >= ATTEMPTS) return res;
			const retryAfter = Number(res.headers.get("retry-after"));
			const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : retryMs * 2 ** (attempt - 1);
			// A limit that lasts (deployments per day) is the answer; the caller explains it.
			if (wait > MAX_RETRY_WAIT_MS) return res;
			await res.body?.cancel();
			await sleep(wait, init.signal);
		}
	}

	async function errorOf(res: Response): Promise<VercelError> {
		const parsed = ErrorBody.safeParse(await res.json().catch(() => null));
		return parsed.success ? parsed.data.error : {};
	}

	/** A failed answer as an error the user can act on; `doing` completes "Vercel couldn't …". */
	function failure(res: Response, error: VercelError, doing: string): DeployError {
		const said = error.message ? ` Vercel says: ${error.message}` : "";
		if (res.status === 401 || (res.status === 403 && error.invalidToken)) {
			return new DeployError(
				"auth",
				"Vercel didn't accept the token. It may have expired or been deleted: create a new one and connect again.",
			);
		}
		if (res.status === 403) {
			return new DeployError(
				"auth",
				teamId
					? `This token can't use the team "${teamId}". Check the team ID, or create a token with access to that team.`
					: `This token isn't allowed to ${doing}. Create a token with full access to your account.${said}`,
			);
		}
		if (res.status === 402) {
			return new DeployError(
				"payment",
				"Vercel needs a payment method on this account before it can publish. Add one in Vercel, then try again.",
			);
		}
		if (res.status === 429) {
			return new DeployError(
				"limit",
				`Your Vercel account reached its limit for now (the free plan allows 100 deployments a day). Try again ${retryWhen(error.limit?.reset)}.`,
			);
		}
		if (res.status >= 500) return new DeployError("host", "Vercel is having trouble right now. Try again in a few minutes.");
		return new DeployError("host", `Vercel couldn't ${doing} (${res.status}).${said}`);
	}

	async function json<T>(res: Response, schema: z.ZodType<T>, doing: string): Promise<T> {
		if (!res.ok) throw failure(res, await errorOf(res), doing);
		const parsed = schema.safeParse(await res.json().catch(() => null));
		if (!parsed.success) throw new DeployError("host", `Vercel sent an answer Vermilion doesn't understand while trying to ${doing}.`);
		return parsed.data;
	}

	async function account(signal?: AbortSignal): Promise<DeployAccount> {
		const { user } = await json(await call("GET", "/v2/user", { signal }), User, "read your account");
		const name = user.name || user.username || user.email || "your Vercel account";
		if (!teamId) return { name, team: null };
		const res = await call("GET", `/v2/teams/${encodeURIComponent(teamId)}`, { signal });
		if (res.status === 404 || res.status === 403) {
			await res.body?.cancel();
			throw new DeployError("auth", `This token can't find the team "${teamId}". Copy the Team ID from the team's settings in Vercel.`);
		}
		const team = await json(res, Team, "read the team");
		return { name, team: team.name || team.slug || teamId };
	}

	async function upload(file: DeployFile, signal: AbortSignal | undefined): Promise<void> {
		const changed = () => new DeployError("files", `${file.path} changed while it was being published. Publish again.`);
		const blob = Bun.file(file.abs);
		if (blob.size !== file.size) throw changed();
		const res = await call("POST", "/v2/files", {
			headers: { "Content-Type": "application/octet-stream", "x-vercel-digest": file.sha },
			body: () => blob,
			signal,
		});
		if (res.ok) {
			await res.body?.cancel();
			return;
		}
		const error = await errorOf(res);
		// 400: the bytes no longer match the digest.
		if (res.status === 400) throw changed();
		throw failure(res, error, `upload ${file.path}`);
	}

	async function deploy(dir: string, deployOptions: DeployOptions): Promise<DeployResult> {
		const { name, signal, onProgress } = deployOptions;
		let projectId = deployOptions.projectId;
		const files = deployOptions.files ?? (await collectFiles(dir, signal ? { signal } : {}));
		const problem = filesProblem(files);
		if (problem) throw problem;
		onProgress?.({ phase: "preparing" });

		const create = () =>
			call("POST", "/v13/deployments", {
				query: { skipAutoDetectionConfirmation: "1" },
				headers: { "Content-Type": "application/json" },
				body: () =>
					JSON.stringify({
						name,
						...(projectId ? { project: projectId } : {}),
						files: files.files.map((f) => ({ file: f.path, sha: f.sha, size: f.size })),
						projectSettings: { framework: "nextjs" },
						target: "production",
					}),
				signal,
			});

		let created: Deployment | null = null;
		// Each round uploads what Vercel says it lacks; a second round only happens if files went missing there meanwhile.
		for (let round = 0; !created; round++) {
			const res = await create();
			if (res.ok) {
				created = await json(res, Deployment, "create the deployment");
				break;
			}
			const error = await errorOf(res);
			if (res.status === 404 && projectId) {
				// The site was deleted on Vercel: publish it as a new one.
				projectId = undefined;
				continue;
			}
			if (error.code !== "missing_files" || !error.missing?.length || round >= 3) throw failure(res, error, "create the deployment");
			const bySha = new Map(files.files.map((f) => [f.sha, f]));
			const missing = [...new Set(error.missing)].map((sha) => bySha.get(sha)).filter((f) => f !== undefined);
			let done = 0;
			let next = 0;
			onProgress?.({ phase: "uploading", done, total: missing.length });
			const worker = async () => {
				for (let file = missing[next++]; file; file = missing[next++]) {
					await upload(file, signal);
					onProgress?.({ phase: "uploading", done: ++done, total: missing.length });
				}
			};
			await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, missing.length) }, worker));
		}

		const id = created.id;
		const path = `/v13/deployments/${encodeURIComponent(id)}`;
		try {
			onProgress?.({ phase: "building", deploymentId: id, projectId: created.projectId ?? null, inspectUrl: created.inspectorUrl ?? null });
			const log: string[] = [];
			const seen = new Set<string>();
			let since: number | undefined;
			/** Reads the build log lines that are new. The log is a convenience: failing to read it never fails the deploy. */
			const pullLog = async () => {
				const res = await call("GET", `/v3/deployments/${encodeURIComponent(id)}/events`, {
					query: { direction: "forward", builds: "1", limit: "-1", ...(since === undefined ? {} : { since: String(since) }) },
					signal,
				});
				const body: unknown = res.ok ? await res.json().catch(() => null) : await res.body?.cancel();
				if (!Array.isArray(body)) return;
				const lines: string[] = [];
				for (const item of body) {
					const event = LogEvent.safeParse(item);
					if (!event.success || !LOG_TYPES.has(event.data.type)) continue;
					const { payload } = event.data;
					const text = payload?.text ?? event.data.text;
					const date = payload?.date ?? event.data.date ?? event.data.created;
					if (!text) continue;
					const key = payload?.id ?? event.data.id ?? `${date}:${text}`;
					if (seen.has(key)) continue;
					seen.add(key);
					if (date !== undefined && (since === undefined || date > since)) since = date;
					for (const line of text.replace(ANSI, "").split(/\r?\n/)) if (line.trim()) lines.push(line.trimEnd());
				}
				if (!lines.length) return;
				log.push(...lines);
				onProgress?.({ phase: "log", lines });
			};

			let deployment = created;
			const deadline = Date.now() + buildTimeoutMs;
			for (;;) {
				const state = deployment.readyState ?? deployment.status ?? "QUEUED";
				await pullLog().catch((err: unknown) => {
					if (signal?.aborted) throw err;
				});
				if (state === "READY") break;
				if (state === "CANCELED") throw new DeployError("canceled", "The deployment was cancelled on Vercel.");
				if (state === "ERROR") {
					throw new DeployError(
						"build",
						"The site was uploaded, but Vercel couldn't build it.",
						firstBuildError(log) ?? deployment.errorMessage ?? (log.slice(-ERROR_LINES).join("\n") || null),
					);
				}
				if (Date.now() > deadline) {
					throw new DeployError(
						"host",
						"Vercel is taking unusually long to build the site. It may still finish: check the deployment on Vercel.",
					);
				}
				await sleep(pollMs, signal);
				deployment = await json(await call("GET", path, { signal }), Deployment, "read the deployment");
			}
			// The production address is assigned just after the build is ready.
			for (let i = 0; i < ALIAS_POLLS && !deployment.alias?.length && deployment.aliasAssigned === false; i++) {
				await sleep(pollMs, signal);
				deployment = await json(await call("GET", path, { signal }), Deployment, "read the deployment");
			}
			const url = liveUrl(deployment);
			if (!url) throw new DeployError("host", "Vercel built the site but didn't say where it lives. Check the deployment on Vercel.");
			return {
				url,
				inspectUrl: deployment.inspectorUrl ?? created.inspectorUrl ?? null,
				deploymentId: id,
				projectId: deployment.projectId ?? created.projectId ?? null,
				fingerprint: files.fingerprint,
			};
		} catch (err) {
			// Cancelled here: stop the build on Vercel too (best effort; it would only use build minutes).
			if (signal?.aborted) {
				await call("PATCH", `/v12/deployments/${encodeURIComponent(id)}/cancel`, { signal: AbortSignal.timeout(10_000) })
					.then((res) => res.body?.cancel())
					.catch(() => {});
			}
			throw err;
		}
	}

	return { id: "vercel", account, deploy };
}
