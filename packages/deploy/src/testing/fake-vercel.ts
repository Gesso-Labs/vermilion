/**
 * A stand-in for the parts of Vercel's REST API the provider uses, for tests: tokens, content-addressed file uploads,
 * deployments that build over a few polls with a log, cancelling, and scripted failures. Serve `handle` with
 * `Bun.serve` (scripts/fake-vercel.ts) or pass `fetch` to the provider.
 */
import { createHash } from "node:crypto";
import type { Fetch } from "../vercel.ts";

export const FAKE_TOKEN = "vercel_fake_token";

export interface FakeVercelConfig {
	/** Polls of a deployment answered BUILDING before its outcome. */
	buildPolls: number;
	outcome: "READY" | "ERROR";
	/** The build log; it appears gradually over the polls. */
	log: string[];
}

export interface FakeDeployment {
	id: string;
	name: string;
	projectId: string;
	files: { file: string; sha: string; size: number }[];
	target: string | null;
	framework: string | null;
	teamId: string | null;
	state: "QUEUED" | "BUILDING" | "READY" | "ERROR" | "CANCELED";
	polls: number;
	config: FakeVercelConfig;
}

export interface FakeVercel {
	handle(req: Request): Promise<Response>;
	/** `handle` in the shape the provider's `fetch` option takes. */
	fetch: Fetch;
	/** Applies to deployments created from now on. */
	config: FakeVercelConfig;
	/** token → the account it belongs to. */
	tokens: Map<string, { username: string; name: string }>;
	/** team id → name. */
	teams: Map<string, string>;
	/** Every accepted upload, in order (a SHA-1 appears once unless it was uploaded again). */
	uploads: { sha: string; size: number }[];
	deployments: FakeDeployment[];
	/** project name → id. */
	projects: Map<string, string>;
	/** Every request as "METHOD /path". */
	requests: string[];
	/** The next `times` requests whose "METHOD /path" starts with `prefix` get this answer instead. */
	failNext(prefix: string, status: number, body?: unknown, times?: number, headers?: Record<string, string>): void;
}

const OK_LOG = [
	"Running build in Washington, D.C., USA (East) – iad1",
	"Installing dependencies...",
	"bun install v1.4.5",
	'Running "bun run build"',
	"▲ Next.js 16.4.6",
	"Creating an optimized production build ...",
	"✓ Compiled successfully",
	"Generating static pages (5/5)",
	"Build Completed in /vercel/output [21s]",
	"Deploying outputs...",
];
const ERROR_LOG = [
	"Running build in Washington, D.C., USA (East) – iad1",
	"Installing dependencies...",
	'Running "bun run build"',
	"▲ Next.js 16.4.6",
	"Creating an optimized production build ...",
	"Failed to compile.",
	"./app/page.tsx:12:7",
	"Type error: Type 'number' is not assignable to type 'string'.",
	'Error: Command "bun run build" exited with 1',
];

const error = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
	Response.json({ error: { code, message, ...extra } }, { status });

export function createFakeVercel(initial: Partial<FakeVercelConfig> = {}): FakeVercel {
	const stored = new Set<string>();
	const failures: { prefix: string; status: number; body: unknown; times: number; headers: Record<string, string> }[] = [];
	let seq = 0;

	const fake: FakeVercel = {
		config: { buildPolls: 2, outcome: "READY", log: [], ...initial },
		tokens: new Map([[FAKE_TOKEN, { username: "ada", name: "Ada Lovelace" }]]),
		teams: new Map([["team_fake", "Analytical Engines"]]),
		uploads: [],
		deployments: [],
		projects: new Map(),
		requests: [],
		failNext(prefix, status, body = { error: { code: "internal_server_error", message: "Scripted failure" } }, times = 1, headers = {}) {
			failures.push({ prefix, status, body, times, headers });
		},
		fetch: (url, init) => fake.handle(new Request(url, init)),
		handle,
	};

	function view(d: FakeDeployment) {
		const ready = d.state === "READY";
		return {
			id: d.id,
			name: d.name,
			projectId: d.projectId,
			url: `${d.name}-${d.id.slice(4)}.vercel.app`,
			inspectorUrl: `https://vercel.com/ada/${d.name}/${d.id.slice(4)}`,
			readyState: d.state,
			status: d.state,
			target: d.target,
			alias: ready ? [`${d.name}.vercel.app`] : [],
			aliasAssigned: ready,
			...(d.state === "ERROR" ? { errorMessage: 'Command "bun run build" exited with 1' } : {}),
		};
	}

	function logOf(d: FakeDeployment): string[] {
		const lines = d.config.log.length ? d.config.log : d.config.outcome === "ERROR" ? ERROR_LOG : OK_LOG;
		const done = d.state === "READY" || d.state === "ERROR";
		return done ? lines : lines.slice(0, Math.ceil((lines.length * Math.min(d.polls, d.config.buildPolls)) / (d.config.buildPolls + 1)));
	}

	async function handle(req: Request): Promise<Response> {
		const url = new URL(req.url);
		const route = `${req.method} ${url.pathname}`;
		fake.requests.push(route);

		// The test's controls (not part of Vercel).
		if (route === "POST /__fake/config") {
			Object.assign(fake.config, await req.json());
			return Response.json(fake.config);
		}
		if (route === "GET /__fake/state") {
			return Response.json({ uploads: fake.uploads.length, deployments: fake.deployments.map(view), requests: fake.requests });
		}

		const scripted = failures.find((f) => route.startsWith(f.prefix));
		if (scripted) {
			if (--scripted.times <= 0) failures.splice(failures.indexOf(scripted), 1);
			await req.body?.cancel();
			return Response.json(scripted.body, { status: scripted.status, headers: scripted.headers });
		}

		const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
		const user = token ? fake.tokens.get(token) : undefined;
		if (!user) return error(403, "forbidden", "Not authorized", { invalidToken: true });
		const teamId = url.searchParams.get("teamId");
		if (teamId && !fake.teams.has(teamId)) return error(403, "forbidden", "Not authorized");

		if (route === "GET /v2/user") return Response.json({ user: { id: "usr_1", ...user, email: `${user.username}@example.com` } });

		const team = /^GET \/v2\/teams\/([^/]+)$/.exec(route);
		if (team) {
			const name = fake.teams.get(decodeURIComponent(team[1] ?? ""));
			return name ? Response.json({ id: team[1], slug: "engines", name }) : error(404, "not_found", "Team not found");
		}

		if (route === "POST /v2/files") {
			const bytes = new Uint8Array(await req.arrayBuffer());
			const digest = req.headers.get("x-vercel-digest");
			if (createHash("sha1").update(bytes).digest("hex") !== digest) return error(400, "bad_request", "Digest is not valid");
			stored.add(digest);
			fake.uploads.push({ sha: digest, size: bytes.length });
			return Response.json({ urls: [] });
		}

		if (route === "POST /v13/deployments") {
			const body = (await req.json()) as {
				name?: string;
				project?: string;
				target?: string;
				files?: FakeDeployment["files"];
				projectSettings?: { framework?: string };
			};
			const files = body.files ?? [];
			if (!files.length) return error(400, "no_files", "No files in the deployment");
			const missing = [...new Set(files.filter((f) => !stored.has(f.sha)).map((f) => f.sha))];
			if (missing.length) return error(400, "missing_files", "Missing files", { missing });
			let name = body.name ?? "site";
			let projectId: string | undefined;
			if (body.project) {
				const known = [...fake.projects].find(([, id]) => id === body.project);
				if (!known) return error(404, "not_found", "Project not found");
				[name, projectId] = known;
			} else projectId = fake.projects.get(name);
			if (!projectId) {
				projectId = `prj_${++seq}`;
				fake.projects.set(name, projectId);
			}
			const deployment: FakeDeployment = {
				id: `dpl_${++seq}`,
				name,
				projectId,
				files,
				target: body.target ?? null,
				framework: body.projectSettings?.framework ?? null,
				teamId,
				state: "QUEUED",
				polls: 0,
				config: { ...fake.config },
			};
			fake.deployments.push(deployment);
			return Response.json(view(deployment));
		}

		const one = /^(GET|PATCH) \/v1[23]\/deployments\/([^/]+)(\/cancel)?$/.exec(route);
		const events = /^GET \/v3\/deployments\/([^/]+)\/events$/.exec(route);
		const deployment = fake.deployments.find((d) => d.id === decodeURIComponent((one?.[2] ?? events?.[1]) || ""));
		if ((one || events) && !deployment) return error(404, "not_found", "Deployment not found");
		if (deployment && one) {
			if (one[1] === "PATCH" && one[3]) deployment.state = "CANCELED";
			else if (one[1] === "GET" && (deployment.state === "QUEUED" || deployment.state === "BUILDING")) {
				deployment.state = ++deployment.polls > deployment.config.buildPolls ? deployment.config.outcome : "BUILDING";
			}
			return Response.json(view(deployment));
		}
		if (deployment && events) {
			const since = Number(url.searchParams.get("since") ?? 0);
			const list = logOf(deployment)
				.map((text, i) => ({
					type: /error|failed/i.test(text) ? "stderr" : "stdout",
					created: 1_700_000_000_000 + i,
					payload: { id: `${deployment.id}-${i}`, deploymentId: deployment.id, text, date: 1_700_000_000_000 + i, serial: String(i) },
				}))
				.filter((event) => event.created >= since);
			return Response.json(list);
		}
		return error(404, "not_found", `No fake route for ${route}`);
	}

	return fake;
}
