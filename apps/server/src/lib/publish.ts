/**
 * Publishing code projects to Vercel: the saved token (checked with Vercel, never sent to the studio) and one publish
 * at a time per project, run in the background while the studio reads its progress (`GET …/publish`).
 *
 * A publish first runs the project's type check (a warning, never a stop), then uploads the files Vercel lacks and
 * waits for its build. The project remembers its site in `.vermilion/deploy.json`, so publishing again updates it.
 */
import {
	collectFiles,
	createVercelProvider,
	type DeployAccount,
	DeployError,
	type DeployFiles,
	type DeployRecord,
	deployName,
	type Fetch,
	FREE_PLAN_BYTES,
	formatBytes,
	type HashCache,
	readDeployRecord,
	writeDeployRecord,
} from "@design-studio/deploy";
import type { ConnectPublish, Project, PublishConnection, PublishStatus } from "@design-studio/workspace";
import { WorkspaceError } from "@design-studio/workspace/server";
import type { PublishConfig, SettingsStore } from "./user-config.ts";

export interface PublisherOptions {
	settings: SettingsStore<PublishConfig>;
	/** Another Vercel API origin (`VERCEL_API_URL`: tests and the fake API). */
	apiUrl?: string | undefined;
	fetch?: Fetch | undefined;
	/** How often a build's state is read. */
	pollMs?: number | undefined;
	/** How long a listing of a project's files is reused (several tabs asking at once). Default 1 s. */
	filesFreshMs?: number | undefined;
	/** The pre-flight check: a warning to show, or null when the project looks fine. Never stops the publish. */
	check?(dir: string, signal: AbortSignal): Promise<string | null>;
	log(line: string): void;
}

/** The project a publish is about. */
export type PublishTarget = Pick<Project, "workspaceId" | "id" | "createdAt">;

export interface Publisher {
	connection(): Promise<PublishConnection>;
	/** Checks the token with Vercel, then saves it; rejects (invalid) with what's wrong. */
	connect(input: ConnectPublish): Promise<PublishConnection>;
	disconnect(): Promise<PublishConnection>;
	status(project: PublishTarget, dir: string): Promise<PublishStatus>;
	/** Starts publishing in the background; conflict while one runs for the project. */
	start(project: PublishTarget, dir: string): Promise<PublishStatus>;
	cancel(project: PublishTarget, dir: string): Promise<PublishStatus>;
	/** Cancels every running publish (server shutdown, a deleted project's folder). */
	dispose(): void;
}

/** Lines of build output kept per project. */
const LOG_LINES = 400;
const ACTIVE: ReadonlySet<PublishStatus["state"]> = new Set(["checking", "uploading", "building"]);

interface Run {
	state: PublishStatus["state"];
	upload: PublishStatus["upload"];
	inspectUrl: string | null;
	error: PublishStatus["error"];
	warnings: string[];
	log: string[];
	controller: AbortController;
}

export function createPublisher(options: PublisherOptions): Publisher {
	const { settings, log } = options;
	const runs = new Map<string, Run>();
	const caches = new Map<string, HashCache>();
	const listings = new Map<string, { at: number; files: Promise<DeployFiles> }>();
	const filesFreshMs = options.filesFreshMs ?? 1000;
	const keyOf = (project: PublishTarget) => `${project.workspaceId}/${project.id}`;

	function provider(vercel: NonNullable<PublishConfig["vercel"]>) {
		return createVercelProvider({
			token: vercel.token,
			teamId: vercel.teamId,
			apiUrl: options.apiUrl,
			fetch: options.fetch,
			pollMs: options.pollMs,
		});
	}

	async function connection(): Promise<PublishConnection> {
		const { vercel } = await settings.read();
		return vercel ? { set: true, user: vercel.user, team: vercel.team } : { set: false, user: null, team: null };
	}

	async function connect(input: ConnectPublish): Promise<PublishConnection> {
		const vercel = { token: input.token, ...(input.teamId ? { teamId: input.teamId } : {}) };
		let account: DeployAccount;
		try {
			account = await provider({ ...vercel, user: "", team: null }).account(AbortSignal.timeout(30_000));
		} catch (err) {
			if (err instanceof DeployError) throw new WorkspaceError("invalid", err.message);
			throw err;
		}
		await settings.write({ ...(await settings.read()), vercel: { ...vercel, user: account.name, team: account.team } });
		log(`Connected Vercel (${account.name}${account.team ? `, team ${account.team}` : ""}).`);
		return { set: true, user: account.name, team: account.team };
	}

	async function disconnect(): Promise<PublishConnection> {
		const { vercel: _removed, ...rest } = await settings.read();
		await settings.write(rest);
		log("Removed the saved Vercel token.");
		return { set: false, user: null, team: null };
	}

	/** The files a publish would upload, listed at most once a second per project. */
	function files(key: string, dir: string): Promise<DeployFiles> {
		const known = listings.get(key);
		if (known && Date.now() - known.at < filesFreshMs) return known.files;
		let cache = caches.get(key);
		if (!cache) {
			cache = new Map();
			caches.set(key, cache);
		}
		const listing = collectFiles(dir, { cache });
		listings.set(key, { at: Date.now(), files: listing });
		listing.catch(() => listings.delete(key));
		return listing;
	}

	async function status(project: PublishTarget, dir: string): Promise<PublishStatus> {
		const key = keyOf(project);
		const [record, listed] = await Promise.all([readDeployRecord(dir), files(key, dir).catch(() => null)]);
		const run = runs.get(key);
		const state = run && (ACTIVE.has(run.state) || run.state === "error") ? run.state : record?.url ? "ready" : "idle";
		return {
			state,
			upload: run && state === "uploading" ? run.upload : null,
			name: record?.name ?? deployName(project.id, `${project.workspaceId}/${project.id}/${project.createdAt}`),
			url: record?.url ?? null,
			inspectUrl: (run?.inspectUrl || record?.inspectUrl) ?? null,
			publishedAt: record?.publishedAt ?? null,
			changed: !record?.fingerprint || !listed || listed.fingerprint !== record.fingerprint,
			files: listed ? { count: listed.files.length, bytes: listed.bytes } : null,
			error: state === "error" ? (run?.error ?? null) : null,
			warnings: run?.warnings ?? [],
			log: run?.log ?? [],
		};
	}

	async function publish(key: string, dir: string, run: Run, name: string, record: DeployRecord | null): Promise<void> {
		const { vercel } = await settings.read();
		if (!vercel) throw new DeployError("auth", "Connect Vercel first.");
		const signal = run.controller.signal;
		const teamId = vercel.teamId ?? null;
		// A site made under another team (or the personal account) isn't this token's: start a new one.
		const projectId = record && record.teamId === teamId ? record.projectId : null;
		// One write at a time: two renames over the same file at once fail on Windows.
		let saving: Promise<void> = Promise.resolve();
		const remember = (next: Partial<DeployRecord>) => {
			const write = saving.then(() => writeRecord(next));
			saving = write.catch(() => {});
			return write;
		};
		const writeRecord = (next: Partial<DeployRecord>) =>
			writeDeployRecord(dir, {
				provider: "vercel",
				name,
				projectId,
				teamId,
				deploymentId: null,
				url: null,
				inspectUrl: null,
				publishedAt: null,
				fingerprint: null,
				...(record && record.teamId === teamId ? record : {}),
				...next,
			});

		if (options.check) {
			const warning = await options.check(dir, signal).catch((err: unknown) => {
				if (signal.aborted) throw err;
				return null;
			});
			if (warning) run.warnings.push(warning);
		}
		signal.throwIfAborted();
		const listed = await collectFiles(dir, { cache: caches.get(key) ?? new Map(), signal });
		if (listed.envFiles.length) {
			run.warnings.push(
				`${listed.envFiles.join(", ")} ${listed.envFiles.length === 1 ? "wasn't" : "weren't"} uploaded: their values stay on this computer. If the site needs them, add them in the project's settings on Vercel.`,
			);
		}
		if (listed.bytes > FREE_PLAN_BYTES) {
			run.warnings.push(`The site is ${formatBytes(listed.bytes)}. Vercel's free plan accepts up to ${formatBytes(FREE_PLAN_BYTES)}.`);
		}
		run.state = "uploading";
		run.upload = { done: 0, total: 0 };

		const result = await provider(vercel).deploy(dir, {
			name,
			projectId: projectId ?? undefined,
			files: listed,
			signal,
			onProgress: (event) => {
				switch (event.phase) {
					case "uploading":
						run.upload = { done: event.done, total: event.total };
						return;
					case "building":
						run.state = "building";
						run.inspectUrl = event.inspectUrl;
						// The site exists on Vercel now: a later publish must update it even if this one fails.
						if (event.projectId && event.projectId !== projectId) {
							remember({ projectId: event.projectId }).catch((err: unknown) => log(`Couldn't save the publish record: ${String(err)}`));
						}
						return;
					case "log":
						run.log.push(...event.lines);
						if (run.log.length > LOG_LINES) run.log.splice(0, run.log.length - LOG_LINES);
						return;
					case "preparing":
						return;
				}
			},
		});
		await remember({
			projectId: result.projectId,
			deploymentId: result.deploymentId,
			url: result.url,
			inspectUrl: result.inspectUrl,
			publishedAt: new Date().toISOString(),
			fingerprint: result.fingerprint,
		});
		log(`Published ${name} → ${result.url}`);
	}

	async function start(project: PublishTarget, dir: string): Promise<PublishStatus> {
		const key = keyOf(project);
		const current = runs.get(key);
		if (current && ACTIVE.has(current.state)) throw new WorkspaceError("conflict", "This project is already being published.");
		if (!(await settings.read()).vercel)
			throw new WorkspaceError("invalid", "Connect Vercel first: paste a token from your Vercel account.");
		const record = await readDeployRecord(dir);
		const name = record?.name ?? (await status(project, dir)).name;
		const run: Run = {
			state: "checking",
			upload: null,
			inspectUrl: null,
			error: null,
			warnings: [],
			log: [],
			controller: new AbortController(),
		};
		runs.set(key, run);
		listings.delete(key);
		publish(key, dir, run, name, record)
			.then(() => {
				run.state = "ready";
			})
			.catch((err: unknown) => {
				if (run.controller.signal.aborted) {
					run.state = "idle";
					return;
				}
				run.state = "error";
				if (err instanceof DeployError) run.error = { code: err.code, message: err.message, detail: err.detail };
				else {
					log(`Publishing ${name} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
					run.error = {
						code: "internal",
						message: "Something went wrong while publishing; the server's log has the details.",
						detail: null,
					};
				}
			})
			.finally(() => {
				run.upload = null;
				listings.delete(key);
			});
		return status(project, dir);
	}

	async function cancel(project: PublishTarget, dir: string): Promise<PublishStatus> {
		const run = runs.get(keyOf(project));
		if (run && ACTIVE.has(run.state)) {
			run.controller.abort();
			run.state = "idle";
			run.upload = null;
		}
		return status(project, dir);
	}

	function dispose(): void {
		for (const run of runs.values()) run.controller.abort();
	}

	return { connection, connect, disconnect, status, start, cancel, dispose };
}
