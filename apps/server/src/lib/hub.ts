/**
 * Runs the chosen agent for the studio: starts and switches its session, keeps every agent's status, forwards the
 * session's events to the studio tabs and handles the messages the tabs send.
 *
 * The server always runs, even when no agent is available yet (first run): the session is then null and the
 * studio's setup flow picks an agent, or adds an API key, over the same connection.
 *
 * Each tab announces the project it has open (`set_project`). The agent's tools work on the project of the active
 * tab: the one that sent the latest prompt (before any prompt, the first tab that announced a project).
 */
import {
	type AgentProvider,
	type AgentSession,
	errorText,
	type ProviderContext,
	type ProviderStatus,
	type SessionOptions,
	withStudioContext,
} from "@design-studio/agent-core";
import type { OpenProject } from "@design-studio/design-tools/server";
import {
	type AgentInfo,
	type ClientMessage,
	PROTOCOL_VERSION,
	type ServerMessage,
	type StateMessage,
	type ToolOutput,
} from "@design-studio/protocol";
import type { UserConfig, UserConfigStore } from "./user-config.ts";

export const NO_AGENT = "Choose an agent first (Agent settings).";

/** A project a studio tab has open, as announced with `set_project`. */
export type ProjectRef = NonNullable<Extract<ClientMessage, { type: "set_project" }>["project"]>;

export interface HubOptions<Client> {
	/** Every agent the server can run, in order of preference for the automatic choice. */
	providers: readonly AgentProvider[];
	store: UserConfigStore;
	/** The agent asked for on the command line (`--agent`) or in STUDIO_AGENT. */
	preferredAgent: string | undefined;
	/** Options for a new session of `provider`, without the user's secrets (the hub adds those). */
	sessionOptions(provider: AgentProvider): Omit<SessionOptions, "context">;
	/** Sends a message to every studio tab. */
	broadcast(msg: ServerMessage): void;
	/** The tab that sent a prompt runs that run's design tools. */
	setActiveClient(client: Client): void;
	/** Settles a design tool call with the studio's answer. */
	settleToolCall(id: string, result: ToolOutput | undefined, error: string | undefined): void;
	/** The project's manifest and folder (workspace store); rejects when it doesn't exist. */
	resolveProject(ref: ProjectRef): Promise<OpenProject>;
	/** A tab opened this project. */
	projectOpened?(open: OpenProject): void;
	/** An agent run ended. */
	runEnded?(): void;
	log(line: string): void;
}

/** The agent the session runs on. */
export interface RunningAgent {
	provider: AgentProvider;
	session: AgentSession;
	/** The provider's detect() detail when the session started, e.g. its version. */
	detail: string;
}

export interface Hub<Client> {
	/** Reads the saved settings, checks every agent and starts the first one that can run. */
	start(): Promise<void>;
	/** The running agent, or null when none is. */
	running(): RunningAgent | null;
	/** Everything the studio needs to (re)draw the agent UI and the chat. */
	state(withTranscript?: boolean): StateMessage;
	/** Handles one message from a studio tab; rejects with an error to send back to that tab. */
	handleMessage(msg: ClientMessage, from: Client): Promise<void>;
	/** Forgets a closed tab and its project. */
	clientClosed(client: Client): void;
	/** The project open in the active tab, resolved to its folder; null when that tab has none. */
	activeProject(): Promise<OpenProject | null>;
	dispose(): Promise<void>;
}

interface Running extends RunningAgent {
	unsubscribe(): void;
}

const CHECKING: ProviderStatus = { available: false, detail: "Checking…" };

export function createHub<Client>(options: HubOptions<Client>): Hub<Client> {
	const { providers, store, broadcast, log } = options;
	let saved: UserConfig = {};
	const statuses = new Map<string, ProviderStatus>();
	let current: Running | null = null;
	/** Agent switches, key changes and re-checks run one at a time, in order. */
	let queue: Promise<unknown> = Promise.resolve();
	/** The project each tab has open, most recently announced last. */
	const projects = new Map<Client, ProjectRef | null>();
	/** The tab whose project the agent's tools work on. */
	let active: Client | null = null;

	function exclusive(task: () => Promise<void>): Promise<void> {
		const run = queue.then(task);
		queue = run.catch(() => {});
		return run;
	}

	const context = (): ProviderContext => ({ apiKeys: saved.apiKeys?.anthropic ? { anthropic: saved.apiKeys.anthropic } : {} });

	function agentInfo(provider: AgentProvider): AgentInfo {
		const { available, detail, apiKey } = statuses.get(provider.id) ?? CHECKING;
		return {
			id: provider.id,
			name: provider.name,
			description: provider.description,
			available,
			detail,
			// Only whether a key is set: the key itself never leaves the server.
			...(apiKey ? { apiKey: { provider: apiKey.provider, set: apiKey.set, url: apiKey.url } } : {}),
		};
	}

	function state(withTranscript = true): StateMessage {
		const agents = providers.map(agentInfo);
		if (!current) {
			return {
				type: "state",
				protocol: PROTOCOL_VERSION,
				agent: null,
				agents,
				harness: "",
				models: [],
				model: null,
				thinking: "",
				thinkingLevels: [],
				imageGen: false,
				busy: false,
				...(withTranscript ? { transcript: [] } : {}),
			};
		}
		// The tool list is for the startup log; the studio doesn't need it.
		const { tools: _tools, ...session } = current.session.state();
		return {
			type: "state",
			protocol: PROTOCOL_VERSION,
			agent: { id: current.provider.id, name: current.provider.name },
			agents,
			...session,
			...(withTranscript ? { transcript: current.session.transcript() } : {}),
		};
	}

	async function detect(provider: AgentProvider): Promise<ProviderStatus> {
		let status: ProviderStatus;
		try {
			status = await provider.detect(context());
		} catch (err) {
			status = { available: false, detail: errorText(err) };
		}
		statuses.set(provider.id, status);
		return status;
	}

	async function detectAll(): Promise<void> {
		await Promise.all(providers.map(detect));
	}

	function describeAgents(): string {
		return providers
			.map((p) => {
				const { available, detail } = statuses.get(p.id) ?? CHECKING;
				return `  ${p.id.padEnd(8)} ${p.name}: ${available ? "available" : "unavailable"}, ${detail}`;
			})
			.join("\n");
	}

	async function startSession(provider: AgentProvider): Promise<Running> {
		const session = await provider.createSession({ ...options.sessionOptions(provider), context: context() });
		const running: Running = { provider, session, detail: statuses.get(provider.id)?.detail ?? "", unsubscribe: () => {} };
		running.unsubscribe = session.subscribe((event) => {
			// A replaced session's late events (its abort, say) must not reach the studio.
			if (current !== running) return;
			broadcast(event.type === "state_changed" ? state(false) : event);
			if (event.type === "run_end") options.runEnded?.();
		});
		return running;
	}

	async function stopSession(running: Running): Promise<void> {
		running.unsubscribe();
		await running.session.abort().catch((err: unknown) => log(`Could not stop the ${running.provider.name} run: ${errorText(err)}`));
		await running.session.dispose().catch((err: unknown) => log(`Could not close the ${running.provider.name} session: ${errorText(err)}`));
	}

	/** Starts the saved agent, else the one asked for at startup, else the first available one. Null when none can run. */
	async function startPreferred(): Promise<Running | null> {
		const ids = [saved.agent, options.preferredAgent, ...providers.map((p) => p.id)].filter((id): id is string => !!id);
		for (const id of new Set(ids)) {
			const provider = providers.find((p) => p.id === id);
			if (!provider) {
				log(`Unknown agent "${id}"; known agents: ${providers.map((p) => p.id).join(", ")}.`);
				continue;
			}
			if (!statuses.get(id)?.available) continue;
			try {
				return await startSession(provider);
			} catch (err) {
				log(`Could not start ${provider.name}: ${errorText(err)}`);
				statuses.set(id, { ...(statuses.get(id) ?? CHECKING), available: false, detail: errorText(err) });
			}
		}
		return null;
	}

	/** After a re-check: start an agent if none runs yet. Returns whether the session changed. */
	async function startIfIdle(): Promise<boolean> {
		if (current) return false;
		current = await startPreferred();
		if (current) log(`Started ${current.provider.name} (${current.detail}).`);
		return current !== null;
	}

	async function save(next: UserConfig): Promise<void> {
		await store.write(next);
		saved = next;
	}

	/** Remembers the user's choice for the next start; a failure is reported but doesn't undo the switch. */
	async function saveChoice(provider: AgentProvider): Promise<void> {
		if (saved.agent === provider.id) return;
		try {
			await save({ ...saved, agent: provider.id });
		} catch (err) {
			log(`Could not save the choice of agent in ${store.file}: ${errorText(err)}`);
			broadcast({ type: "notice", text: `${provider.name} runs now, but the choice couldn't be saved: ${errorText(err)}` });
		}
	}

	async function setAgent(id: string): Promise<void> {
		const provider = providers.find((p) => p.id === id);
		if (!provider) throw new Error(`Unknown agent "${id}".`);
		if (current?.provider === provider) {
			await saveChoice(provider);
			broadcast(state(false));
			return;
		}
		const before = JSON.stringify(statuses.get(id));
		const status = await detect(provider);
		if (!status.available) {
			if (JSON.stringify(status) !== before) broadcast(state(false));
			throw new Error(`${provider.name} isn't available: ${status.detail}`);
		}
		const previous = current;
		// Stop the old agent's run first, but keep its session until the new one has started, so a failure changes nothing.
		await previous?.session.abort().catch(() => {});
		const next = await startSession(provider);
		current = next;
		if (previous) await stopSession(previous);
		log(`Switched to ${provider.name} (${next.detail}).`);
		await saveChoice(provider);
		broadcast(state(true));
	}

	async function setApiKey(key: string | null): Promise<void> {
		const before = saved.apiKeys?.anthropic;
		const { anthropic: _old, ...otherKeys } = saved.apiKeys ?? {};
		const apiKeys = key ? { ...otherKeys, anthropic: key } : otherKeys;
		const { apiKeys: _apiKeys, ...rest } = saved;
		// A failed write changes nothing and the error goes back to the studio.
		await save(Object.keys(apiKeys).length ? { ...rest, apiKeys } : rest);
		log(key ? "Saved the Anthropic API key." : "Removed the saved Anthropic API key.");
		await detectAll();

		let changed = false;
		const running = current;
		const runningKey = running ? statuses.get(running.provider.id)?.apiKey : undefined;
		// The running agent uses this key (and not one from its environment, which wins): restart it with the new one.
		if (running && runningKey?.provider === "anthropic" && runningKey.source !== "env" && before !== (key ?? undefined)) {
			current = null;
			changed = true;
			await stopSession(running);
			if (statuses.get(running.provider.id)?.available) {
				try {
					current = await startSession(running.provider);
					log(`Restarted ${running.provider.name} with the new API key.`);
				} catch (err) {
					broadcast({ type: "error", message: `Could not restart ${running.provider.name}: ${errorText(err)}` });
				}
			} else log(`Stopped ${running.provider.name}: ${statuses.get(running.provider.id)?.detail ?? "unavailable"}`);
		}
		if (await startIfIdle()) changed = true;
		broadcast(state(changed));
	}

	async function refreshAgents(): Promise<void> {
		await detectAll();
		broadcast(state(await startIfIdle()));
	}

	function requireSession(): AgentSession {
		if (!current) throw new Error(NO_AGENT);
		return current.session;
	}

	async function handleMessage(msg: ClientMessage, from: Client): Promise<void> {
		switch (msg.type) {
			case "tool_result":
				options.settleToolCall(msg.id, msg.result, msg.error === undefined ? undefined : msg.error || "The studio reported an error.");
				return;
			case "prompt": {
				const session = requireSession();
				options.setActiveClient(from);
				active = from;
				const project = projects.get(from);
				const context = [project ? `Open project: a ${project.type} project.` : "", msg.context ?? ""].filter(Boolean).join("\n");
				// Not awaited: a run lasts as long as the agent works; its progress arrives as events.
				session
					.prompt({ text: withStudioContext(msg.text, context || undefined), images: msg.images })
					.catch((err: unknown) => broadcast({ type: "error", message: errorText(err) }));
				return;
			}
			case "set_project": {
				projects.delete(from);
				projects.set(from, msg.project);
				active ??= from;
				if (msg.project) options.projectOpened?.(await options.resolveProject(msg.project));
				return;
			}
			case "abort":
				await current?.session.abort();
				return;
			case "new_chat":
				await requireSession().newChat();
				broadcast(state());
				return;
			case "set_model":
				await requireSession().setModel(msg.provider, msg.id);
				broadcast(state(false));
				return;
			case "set_thinking":
				await requireSession().setThinking(msg.level);
				broadcast(state(false));
				return;
			case "set_agent":
				return exclusive(() => setAgent(msg.id));
			case "set_api_key":
				return exclusive(() => setApiKey(msg.key));
			case "refresh_agents":
				return exclusive(refreshAgents);
		}
	}

	async function start(): Promise<void> {
		saved = await store.read();
		await detectAll();
		log(`Agents:\n${describeAgents()}`);
		current = await startPreferred();
		if (!current) log("No agent can run yet: choose one in the studio (Agent settings), or install omp or add an Anthropic API key.");
	}

	async function dispose(): Promise<void> {
		await queue;
		const running = current;
		current = null;
		if (running) await stopSession(running);
	}

	function clientClosed(client: Client): void {
		projects.delete(client);
		if (active === client) active = [...projects.keys()].at(-1) ?? null;
	}

	async function activeProject(): Promise<OpenProject | null> {
		const ref = active === null ? undefined : projects.get(active);
		return ref ? options.resolveProject(ref) : null;
	}

	return { start, running: () => current, state, handleMessage, clientClosed, activeProject, dispose };
}
