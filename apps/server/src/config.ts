/** Server settings from CLI flags and environment variables. */
import { homedir } from "node:os";
import path from "node:path";

const argv = Bun.argv.slice(2);
const flag = (name: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 ? argv[i + 1] : undefined;
};

export const config = {
	port: Number(flag("port") ?? process.env.AGENT_PORT ?? 4317),
	/**
	 * The agent to start when the user hasn't chosen one in the studio yet: a provider id from providers.ts (`--agent` or
	 * STUDIO_AGENT). Without it (or when it can't run) the first available agent starts.
	 */
	agent: flag("agent") ?? process.env.STUDIO_AGENT,
	/**
	 * The studio's origin for the project links outside agents (MCP) get, from VERMILION_STUDIO_URL; without it, the
	 * origin of the newest studio tab, else http://localhost:3001.
	 */
	studioUrl: process.env.VERMILION_STUDIO_URL?.trim() || undefined,
	/**
	 * Studio origins allowed to open the WebSocket (and to call `/mcp` from a browser), so other websites can't drive
	 * the agent. By default any localhost / 127.0.0.1 port is allowed (Next.js picks another port when 3000 is busy);
	 * STUDIO_ORIGINS replaces that with an explicit comma-separated list.
	 */
	isAllowedOrigin: (origin: string | null): boolean => {
		if (!origin) return false;
		const explicit = process.env.STUDIO_ORIGINS?.split(",")
			.map((o) => o.trim())
			.filter(Boolean);
		if (explicit?.length) return explicit.includes(origin);
		return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
	},
	/** `--model` and `--thinking` are adapter-specific, so they apply to the `--agent` agent only (omp when none is named). */
	flagsAgent: flag("agent") ?? process.env.STUDIO_AGENT ?? "omp",
	modelPattern: flag("model"),
	thinking: flag("thinking"),
	imageGen: !argv.includes("--no-image-gen"),
	/** The session's working directory: an empty sandbox, so no project context leaks into the prompt. */
	workDir: path.join(import.meta.dir, "..", ".workspace"),
	/** Where workspaces and the workspace registry live: VERMILION_HOME, else ~/Vermilion. */
	workspacesRoot: process.env.VERMILION_HOME?.trim() || path.join(homedir(), "Vermilion"),
	/** Another origin for Vercel's REST API (VERCEL_API_URL): the browser tests point it at a fake API. */
	vercelApiUrl: process.env.VERCEL_API_URL?.trim() || undefined,
};
