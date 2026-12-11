/** Pure helpers shared by the agent picker, the model/effort controls and the status badge. */
import type { AgentSnapshot } from "@design-studio/editor-engine";

export type AgentInfo = AgentSnapshot["agents"][number];
export type ModelInfo = AgentSnapshot["models"][number];

export type Effort = "fast" | "balanced" | "best";

export const EFFORTS: readonly { id: Effort; label: string; hint: string }[] = [
	{ id: "fast", label: "Fast", hint: "Quick drafts" },
	{ id: "balanced", label: "Balanced", hint: "Everyday work" },
	{ id: "best", label: "Best", hint: "Thinks longest" },
];

/** Maps the three effort choices onto the agent's thinking levels; null when the agent has none. */
export function effortLevels(levels: readonly string[]): Record<Effort, string> | null {
	const thinking = levels.filter((l) => l !== "off" && l !== "none");
	const pool = thinking.length > 0 ? thinking : [...levels];
	if (pool.length === 0) return null;
	const pick = (preferred: string[], fallback: number) => preferred.find((p) => pool.includes(p)) ?? pool[fallback];
	return {
		fast: pick(["low", "minimal"], 0),
		balanced: pick(["medium"], Math.floor((pool.length - 1) / 2)),
		best: pick(["high", "xhigh", "max"], pool.length - 1),
	};
}

/** Which effort the current thinking level corresponds to; `prefer` breaks ties when two efforts share a level. */
export function effortOf(levels: readonly string[], thinking: string, prefer?: Effort | null): Effort | null {
	const map = effortLevels(levels);
	if (!map) return null;
	if (prefer && map[prefer] === thinking) return prefer;
	return EFFORTS.find((e) => map[e.id] === thinking)?.id ?? null;
}

const RECOMMENDED = [/claude.*opus/i, /claude.*sonnet/i, /claude/i, /gpt-5/i, /gemini.*pro/i];

/** The model we suggest for design work: a strong vision model, newest version first. */
export function recommendedModel(models: readonly ModelInfo[]): ModelInfo | null {
	const vision = models.filter((m) => m.vision);
	const pool = vision.length > 0 ? vision : models;
	for (const re of RECOMMENDED) {
		const matches = pool.filter((m) => re.test(m.id) || re.test(m.name));
		if (matches.length > 0) {
			return [...matches].sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }))[0];
		}
	}
	return pool[0] ?? null;
}

export const sameModel = (a: { provider: string; id: string } | null, b: { provider: string; id: string } | null) =>
	!!a && !!b && a.provider === b.provider && a.id === b.id;

/** Display name of the running model, without the vendor prefix ("Claude Sonnet 4.5" → "Sonnet 4.5"). */
export function shortModelName(snapshot: AgentSnapshot): string {
	const { model } = snapshot;
	if (!model) return "";
	const info = snapshot.models.find((m) => sameModel(m, model));
	const name = info?.name || model.id;
	return name.replace(/^(claude|anthropic)[\s:/-]+/i, "").trim() || name;
}

/** Groups models by provider, keeping the server's order inside each group. */
export function groupByProvider(models: readonly ModelInfo[]): { provider: string; models: ModelInfo[] }[] {
	const groups = new Map<string, ModelInfo[]>();
	for (const m of models) {
		const list = groups.get(m.provider);
		if (list) list.push(m);
		else groups.set(m.provider, [m]);
	}
	return [...groups].map(([provider, list]) => ({ provider, models: list }));
}

export type AgentStatus = "ready" | "needs-key" | "key-rejected" | "needs-install";

export function agentStatus(info: AgentInfo): AgentStatus {
	if (info.available) return "ready";
	if (info.apiKey) return info.apiKey.set ? "key-rejected" : "needs-key";
	return "needs-install";
}

export function agentStatusText(info: AgentInfo): string {
	switch (agentStatus(info)) {
		case "ready": {
			// "19.4.9 from C:\Users\…": the version only (the card's tooltip has the whole detail).
			const version = info.detail.split(" from ")[0]?.trim();
			return version ? `Ready · ${version}` : "Ready";
		}
		case "needs-key":
			return "Needs an API key";
		case "key-rejected":
			return info.detail || "The saved API key doesn't work";
		case "needs-install":
			return info.detail || "Not installed";
	}
}

/** First available agent, preferring the one already running. */
export function defaultAgentId(snapshot: AgentSnapshot): string | null {
	if (snapshot.agent) return snapshot.agent.id;
	return snapshot.agents.find((a) => a.available)?.id ?? snapshot.agents[0]?.id ?? null;
}

export const AGENT_SERVER_COMMAND = "bun run dev";
export const OMP_INSTALL_COMMAND = "bun install -g @oh-my-pi/pi-coding-agent";
