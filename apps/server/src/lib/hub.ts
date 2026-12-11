/**
 * Runs the chosen agent for the studio: keeps every agent's status, starts one conversation per project, forwards each
 * conversation's events to the tabs that have its project open and handles the messages the tabs send.
 *
 * The server always runs, even when no agent is available yet (first run): there is then no agent and the studio's
 * setup flow picks one, or adds an API key, over the same connection.
 *
 * Each tab announces the project it has open (`set_project`, null for none). Every project has its own conversation
 * (a "thread": its own agent session, kept in the project's `.vermilion/chat` folder so it survives restarts) and the
 * agent's tools in it work on that project. Threads are independent, so runs in two projects go on in parallel; a tab
 * sees only its project's thread, plus which other projects the agent is working in (`elsewhere`). A tab that opens a
 * project mid-run gets the run's live state (see run-tracker.ts). While any tab has a code project (website or web app)
 * open, the hub keeps one watch on it and sends its live changes (`project_event`) to exactly the tabs that have it
 * open; a tab that opens it first gets the dev server's and the compiler's current state. Images attached to a prompt
 * in a code project are saved into it, and the prompt's context names them.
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
import { libraryContext } from "@design-studio/design-tools";
import type { OpenProject } from "@design-studio/design-tools/server";
import {
	type AgentInfo,
	type ClientMessage,
	type ImageData,
	PROTOCOL_VERSION,
	type ProjectEvent,
	type ServerMessage,
	type StateMessage,
	type ToolOutput,
} from "@design-studio/protocol";
import { isCodeProjectType } from "@design-studio/workspace";
import { createRunTracker, type RunTracker } from "./run-tracker.ts";
import type { UserConfig, UserConfigStore } from "./user-config.ts";

export const NO_AGENT = "Choose an agent first (Agent settings).";

/** A project a studio tab has open, as announced with `set_project`. */
export type ProjectRef = NonNullable<Extract<ClientMessage, { type: "set_project" }>["project"]>;

/** Which project, without its type. */
export type ProjectId = Pick<ProjectRef, "workspaceId" | "projectId">;

/** Live changes of one open code project (website or web app), while any tab has it open. */
export interface ProjectWatch {
	/** The state a tab that just opened the project needs first (dev server, compiler). */
	current(): ProjectEvent["event"][];
	close(): void;
}

export interface HubOptions<Client> {
	/** Every agent the server can run, in order of preference for the automatic choice. */
	providers: readonly AgentProvider[];
	store: UserConfigStore;
	/** The agent asked for on the command line (`--agent`) or in STUDIO_AGENT. */
	preferredAgent: string | undefined;
	/**
	 * Options for a new session of `provider` for one project's conversation (null: tabs without a project), without the
	 * user's secrets (the hub adds those). Its tools work on that project; `chatDir` keeps the conversation.
	 */
	sessionOptions(provider: AgentProvider, project: OpenProject | null): Omit<SessionOptions, "context">;
	/** Sends a message to every studio tab. */
	broadcast(msg: ServerMessage): void;
	/** Sends a message to one studio tab. */
	send(client: Client, msg: ServerMessage): void;
	/** Settles a design tool call with the studio's answer. */
	settleToolCall(id: string, result: ToolOutput | undefined, error: string | undefined): void;
	/** The project's manifest and folder (workspace store); rejects when it doesn't exist. */
	resolveProject(ref: ProjectRef): Promise<OpenProject>;
	/** A tab opened this project. */
	projectOpened?(open: OpenProject): void;
	/** This tab has just opened (and still has) the project: e.g. to tell it which outside agents work on it. */
	tabOpenedProject?(client: Client, ref: ProjectRef): void;
	/** Starts watching a code project (website or web app) that a first tab opened; closed when the last tab leaves it. */
	watchProject?(open: OpenProject, emit: (event: ProjectEvent["event"]) => void): ProjectWatch;
	/** Saves a prompt's images into a code project (`.vermilion/attachments/`); resolves with their project paths. */
	saveAttachments?(open: OpenProject, images: ImageData[]): Promise<string[]>;
	/** An agent run ended. */
	runEnded?(): void;
	log(line: string): void;
}

/** The agent that runs, and the session of its conversation for tabs without a project. */
export interface RunningAgent {
	provider: AgentProvider;
	session: AgentSession;
	/** The provider's detect() detail when the agent started, e.g. its version. */
	detail: string;
}

export interface Hub<Client> {
	/** Reads the saved settings, checks every agent and starts the first one that can run. */
	start(): Promise<void>;
	/** The running agent, or null when none is. */
	running(): RunningAgent | null;
	/**
	 * Everything the studio needs to (re)draw the agent UI. For a tab that announced its project: that project's
	 * conversation (`busy`, `run`), with the transcript when `withTranscript`. Without a tab: the agent's state, busy
	 * when any project's run is in progress.
	 */
	state(client?: Client, withTranscript?: boolean): StateMessage;
	/** Handles one message from a studio tab; rejects with an error to send back to that tab. */
	handleMessage(msg: ClientMessage, from: Client): Promise<void>;
	/** Forgets a closed tab and its project. */
	clientClosed(client: Client): void;
	/** The tabs that have this project open, the most recently active (latest message) first. */
	tabsWith(project: ProjectId): Client[];
	/** The tab a project's design tools run in (null: tabs without a project): its most recently active one. */
	tabFor(project: ProjectId | null): Client | null;
	/** Whether the built-in agent is in a run in this project. */
	agentBusyOn(project: ProjectId): boolean;
	/** Every project the built-in agent is working in right now. */
	busyProjects(): ProjectId[];
	/** Whether the agent uses the skill library on its own (the user's setting, on unless turned off). */
	useLibrary(): boolean;
	dispose(): Promise<void>;
}

/** The agent the user chose (or the automatic choice) while it runs. */
interface Agent {
	provider: AgentProvider;
	detail: string;
}

/** One project's conversation. */
interface Thread {
	key: string;
	ref: ProjectRef | null;
	/** The project's name, for the other projects' tabs ("working in HIVEN"). */
	name: string;
	agent: Agent;
	session: AgentSession;
	tracker: RunTracker;
	unsubscribe(): void;
}

const CHECKING: ProviderStatus = { available: false, detail: "Checking…" };
/** The thread of tabs without a project. */
const NO_PROJECT = "";

export function createHub<Client>(options: HubOptions<Client>): Hub<Client> {
	const { providers, store, broadcast, log } = options;
	let saved: UserConfig = {};
	const statuses = new Map<string, ProviderStatus>();
	let current: Agent | null = null;
	/** The model and thinking level the user picked; every thread (new ones too) uses them. */
	let chosenModel: { provider: string; id: string } | null = null;
	let chosenThinking: string | null = null;
	/** Agent switches, key changes and re-checks run one at a time, in order. */
	let queue: Promise<unknown> = Promise.resolve();
	/** The project each tab has open, most recently announced last; absent until the tab announced one. */
	const projects = new Map<Client, ProjectRef | null>();
	/** One watch per open code project ("workspace/project"). */
	const watches = new Map<string, ProjectWatch>();
	/** One conversation per project ("workspace/project"; NO_PROJECT for tabs without one), while open or running. */
	const threads = new Map<string, Thread>();
	/** Threads being started, so two tabs opening a project at once share one. */
	const opening = new Map<string, Promise<Thread>>();
	const projectKey = (ref: ProjectId) => `${ref.workspaceId}/${ref.projectId}`;
	const keyOf = (ref: ProjectId | null | undefined) => (ref ? projectKey(ref) : NO_PROJECT);
	/** When each tab last sent a message (a counter, not a clock), for picking the most recently active tab. */
	const lastSeen = new Map<Client, number>();
	let seen = 0;

	function sendProjectEvent(to: Client, ref: ProjectRef, event: ProjectEvent["event"]): void {
		options.send(to, { type: "project_event", project: { workspaceId: ref.workspaceId, projectId: ref.projectId }, event });
	}

	/** Every tab that has the project open now. */
	function emitToProject(ref: ProjectRef, event: ProjectEvent["event"]): void {
		const key = projectKey(ref);
		for (const [client, open] of projects) if (open && projectKey(open) === key) sendProjectEvent(client, open, event);
	}

	/** The tabs on a thread's project (or without a project), most recently active first. */
	function tabsOn(key: string): Client[] {
		const tabs: Client[] = [];
		for (const [client, open] of projects) if (open !== undefined && keyOf(open) === key) tabs.push(client);
		return tabs.sort((a, b) => (lastSeen.get(b) ?? 0) - (lastSeen.get(a) ?? 0));
	}

	/** A tab left `ref`: stops watching it, and closes its idle conversation, when no other tab has it open. */
	function released(ref: ProjectRef | null | undefined): void {
		if (ref === undefined) return;
		const key = keyOf(ref);
		if (tabsOn(key).length) return;
		watches.get(key)?.close();
		watches.delete(key);
		closeIfIdle(key);
	}

	/** Closes a project's conversation that no tab shows and no run uses; it reopens from its folder when needed. */
	function closeIfIdle(key: string): void {
		const thread = threads.get(key);
		if (!thread || key === NO_PROJECT || tabsOn(key).length || thread.session.state().busy) return;
		threads.delete(key);
		void closeThread(thread);
	}

	/** Watches a code project the tab still has open, and gives the tab its current state. */
	function watchOpened(from: Client, ref: ProjectRef, open: OpenProject): void {
		if (!options.watchProject || !isCodeProjectType(open.project.type) || projects.get(from) !== ref) return;
		const key = projectKey(ref);
		let watch = watches.get(key);
		if (!watch) {
			try {
				watch = options.watchProject(open, (event) => emitToProject(ref, event));
			} catch (err) {
				// Live updates are a convenience: the editor still works (and refreshes after runs) without them.
				log(`Couldn't watch "${open.project.name}" for changes: ${errorText(err)}`);
				return;
			}
			watches.set(key, watch);
		}
		for (const event of watch.current()) sendProjectEvent(from, ref, event);
	}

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

	const busyThreads = () => [...threads.values()].filter((t) => t.session.state().busy);

	function state(client?: Client, withTranscript = true): StateMessage {
		const agents = providers.map(agentInfo);
		const ref = client === undefined ? undefined : projects.get(client);
		const key = ref === undefined ? undefined : keyOf(ref);
		const project = ref === undefined ? {} : { project: ref && { workspaceId: ref.workspaceId, projectId: ref.projectId } };
		// The tab's own conversation; while it is still opening, the agent's state comes from the one without a project.
		const thread = key === undefined ? undefined : threads.get(key);
		const source = thread ?? threads.get(NO_PROJECT);
		if (!current || !source) {
			return {
				type: "state",
				protocol: PROTOCOL_VERSION,
				agent: current && { id: current.provider.id, name: current.provider.name },
				agents,
				harness: "",
				models: [],
				model: null,
				thinking: "",
				thinkingLevels: [],
				imageGen: false,
				useLibrary: saved.useLibrary !== false,
				busy: false,
				...project,
				...(withTranscript && key !== undefined ? { transcript: [] } : {}),
			};
		}
		// The tool list is for the startup log; the studio doesn't need it.
		const { tools: _tools, busy: _busy, ...session } = source.session.state();
		const elsewhere = busyThreads().flatMap((t) =>
			t.ref && t.key !== key ? [{ workspaceId: t.ref.workspaceId, projectId: t.ref.projectId, name: t.name }] : [],
		);
		const run = thread?.tracker.run();
		return {
			type: "state",
			protocol: PROTOCOL_VERSION,
			agent: { id: current.provider.id, name: current.provider.name },
			agents,
			...session,
			useLibrary: saved.useLibrary !== false,
			busy: key === undefined ? busyThreads().length > 0 : !!thread?.session.state().busy,
			...project,
			...(run ? { run } : {}),
			...(key === undefined ? {} : { elsewhere }),
			...(withTranscript && thread ? { transcript: thread.tracker.annotate(thread.session.transcript()) } : {}),
		};
	}

	/** Sends every tab its own state (the agent changed, or a run started or ended somewhere). */
	function sendStates(withTranscript: boolean): void {
		for (const client of projects.keys()) options.send(client, state(client, withTranscript));
	}

	/** Tabs that connected but haven't announced a project yet get the agent's state. */
	function broadcastState(withTranscript: boolean): void {
		broadcast(state(undefined, false));
		sendStates(withTranscript);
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

	/** Starts a conversation of `agent` for a project (null: tabs without one). */
	async function createThread(agent: Agent, ref: ProjectRef | null): Promise<Thread> {
		const open = ref ? await options.resolveProject(ref) : null;
		const session = await agent.provider.createSession({ ...options.sessionOptions(agent.provider, open), context: context() });
		const thread: Thread = {
			key: keyOf(ref),
			ref,
			name: open?.project.name ?? "",
			agent,
			session,
			tracker: createRunTracker(),
			unsubscribe: () => {},
		};
		try {
			if (chosenModel) await session.setModel(chosenModel.provider, chosenModel.id);
			if (chosenThinking) await session.setThinking(chosenThinking);
		} catch (err) {
			log(`Couldn't apply the chosen model or thinking level: ${errorText(err)}`);
		}
		thread.unsubscribe = session.subscribe((event) => {
			// A replaced or closed thread's late events (its abort, say) must not reach the studio.
			if (threads.get(thread.key) !== thread) return;
			thread.tracker.handle(event);
			if (event.type === "state_changed") {
				for (const client of tabsOn(thread.key)) options.send(client, state(client, false));
				return;
			}
			for (const client of tabsOn(thread.key)) options.send(client, event);
			if (event.type === "run_start" || event.type === "run_end") {
				// The other projects' tabs show where the agent is working.
				for (const [client, open] of projects)
					if (open !== undefined && keyOf(open) !== thread.key) options.send(client, state(client, false));
			}
			if (event.type === "run_end") {
				options.runEnded?.();
				closeIfIdle(thread.key);
			}
		});
		return thread;
	}

	async function closeThread(thread: Thread): Promise<void> {
		thread.unsubscribe();
		await thread.session.abort().catch((err: unknown) => log(`Could not stop the ${thread.agent.provider.name} run: ${errorText(err)}`));
		await thread.session
			.dispose()
			.catch((err: unknown) => log(`Could not close the ${thread.agent.provider.name} session: ${errorText(err)}`));
	}

	/** The conversation of a project (null: tabs without one), started (or resumed from its folder) when needed. */
	function threadFor(ref: ProjectRef | null): Promise<Thread> {
		const agent = current;
		if (!agent) return Promise.reject(new Error(NO_AGENT));
		const key = keyOf(ref);
		const existing = threads.get(key);
		if (existing) return Promise.resolve(existing);
		let pending = opening.get(key);
		if (!pending) {
			pending = (async () => {
				const thread = await createThread(agent, ref);
				// The agent changed meanwhile: this session belongs to the old one.
				if (current !== agent || threads.has(key)) {
					await closeThread(thread);
					return threadFor(ref);
				}
				threads.set(key, thread);
				return thread;
			})().finally(() => opening.delete(key));
			opening.set(key, pending);
		}
		return pending;
	}

	/** Starts `provider` with its conversation for tabs without a project (which proves it can run). */
	async function startAgent(provider: AgentProvider): Promise<Thread> {
		const agent: Agent = { provider, detail: statuses.get(provider.id)?.detail ?? "" };
		return createThread(agent, null);
	}

	/** Makes `thread`'s agent the current one; the previous agent's conversations close. */
	async function adopt(thread: Thread | null): Promise<void> {
		const previous = [...threads.values()];
		threads.clear();
		current = thread?.agent ?? null;
		if (thread) threads.set(NO_PROJECT, thread);
		await Promise.all(previous.map(closeThread));
	}

	/** Every tab's project gets a conversation of the current agent, and every tab its redrawn chat. */
	async function reopenThreads(): Promise<void> {
		const refs = new Map<string, ProjectRef>();
		for (const open of projects.values()) if (open) refs.set(projectKey(open), open);
		await Promise.all(
			[...refs.values()].map((ref) =>
				threadFor(ref).catch((err: unknown) => log(`Couldn't open the conversation of ${projectKey(ref)}: ${errorText(err)}`)),
			),
		);
	}

	/** Starts the saved agent, else the one asked for at startup, else the first available one. Null when none can run. */
	async function startPreferred(): Promise<Thread | null> {
		const ids = [saved.agent, options.preferredAgent, ...providers.map((p) => p.id)].filter((id): id is string => !!id);
		for (const id of new Set(ids)) {
			const provider = providers.find((p) => p.id === id);
			if (!provider) {
				log(`Unknown agent "${id}"; known agents: ${providers.map((p) => p.id).join(", ")}.`);
				continue;
			}
			if (!statuses.get(id)?.available) continue;
			try {
				return await startAgent(provider);
			} catch (err) {
				log(`Could not start ${provider.name}: ${errorText(err)}`);
				statuses.set(id, { ...(statuses.get(id) ?? CHECKING), available: false, detail: errorText(err) });
			}
		}
		return null;
	}

	/** After a re-check: start an agent if none runs yet. Returns whether the agent changed. */
	async function startIfIdle(): Promise<boolean> {
		if (current) return false;
		const started = await startPreferred();
		if (!started) return false;
		await adopt(started);
		log(`Started ${started.agent.provider.name} (${started.agent.detail}).`);
		await reopenThreads();
		return true;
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
			broadcastState(false);
			return;
		}
		const before = JSON.stringify(statuses.get(id));
		const status = await detect(provider);
		if (!status.available) {
			if (JSON.stringify(status) !== before) broadcastState(false);
			throw new Error(`${provider.name} isn't available: ${status.detail}`);
		}
		// Stop the old agent's runs first, but keep its sessions until the new one has started, so a failure changes nothing.
		await Promise.all([...threads.values()].map((t) => t.session.abort().catch(() => {})));
		const next = await startAgent(provider);
		await adopt(next);
		log(`Switched to ${provider.name} (${next.agent.detail}).`);
		await saveChoice(provider);
		await reopenThreads();
		broadcastState(true);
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
			changed = true;
			await adopt(null);
			if (statuses.get(running.provider.id)?.available) {
				try {
					await adopt(await startAgent(running.provider));
					log(`Restarted ${running.provider.name} with the new API key.`);
					await reopenThreads();
				} catch (err) {
					broadcast({ type: "error", message: `Could not restart ${running.provider.name}: ${errorText(err)}` });
				}
			} else log(`Stopped ${running.provider.name}: ${statuses.get(running.provider.id)?.detail ?? "unavailable"}`);
		}
		if (await startIfIdle()) changed = true;
		broadcastState(changed);
	}

	async function refreshAgents(): Promise<void> {
		await detectAll();
		broadcastState(await startIfIdle());
	}

	/** The thread of the tab's project. */
	function threadOf(client: Client): Promise<Thread> {
		return threadFor(projects.get(client) ?? null);
	}

	/** The prompt's images saved into its code project; none for canvas projects. Failing to save only loses the line. */
	async function saveAttachments(ref: ProjectRef, images: ImageData[]): Promise<string[]> {
		if (!options.saveAttachments || !isCodeProjectType(ref.type)) return [];
		try {
			return await options.saveAttachments(await options.resolveProject(ref), images);
		} catch (err) {
			log(`Couldn't save the attached images: ${errorText(err)}`);
			return [];
		}
	}

	/** Applies a model or thinking change to every conversation. */
	async function applyToAll(change: (session: AgentSession) => Promise<void>): Promise<void> {
		const [first, ...others] = [...threads.values()];
		// The first one reports an invalid choice to the tab; the others follow it.
		if (first) await change(first.session);
		await Promise.all(others.map((t) => change(t.session).catch((err: unknown) => log(`Couldn't apply the change: ${errorText(err)}`))));
	}

	async function handleMessage(msg: ClientMessage, from: Client): Promise<void> {
		lastSeen.set(from, ++seen);
		switch (msg.type) {
			case "tool_result":
				options.settleToolCall(msg.id, msg.result, msg.error === undefined ? undefined : msg.error || "The studio reported an error.");
				return;
			case "prompt": {
				const thread = await threadOf(from);
				const project = projects.get(from);
				const attached = project && msg.images.length ? await saveAttachments(project, msg.images) : [];
				const context = [
					project ? `Open project: a ${project.type} project.` : "",
					project && isCodeProjectType(project.type) ? libraryContext(saved.useLibrary !== false) : "",
					attached.length ? `Attached images saved in the project: ${attached.join(", ")} (place them with code_add_media).` : "",
					msg.context ?? "",
				]
					.filter(Boolean)
					.join("\n");
				// The project's other tabs show the prompt too; the sender already does.
				for (const client of tabsOn(thread.key)) {
					if (client !== from) options.send(client, { type: "user_message", text: msg.text, images: msg.images });
				}
				// Not awaited: a run lasts as long as the agent works; its progress arrives as events.
				thread.session.prompt({ text: withStudioContext(msg.text, context || undefined), images: msg.images }).catch((err: unknown) => {
					for (const client of tabsOn(thread.key)) options.send(client, { type: "error", message: errorText(err) });
				});
				return;
			}
			case "set_project": {
				const before = projects.get(from);
				projects.delete(from);
				projects.set(from, msg.project);
				released(before);
				const ref = msg.project;
				if (ref) {
					const open = await options.resolveProject(ref);
					options.projectOpened?.(open);
					// The tab may have moved on (or closed) while the project was looked up.
					watchOpened(from, ref, open);
					if (projects.get(from) === ref) options.tabOpenedProject?.(from, ref);
				}
				// The chat of the tab's project: the running conversation, or resumed from the project's folder.
				if (current) {
					try {
						await threadFor(ref);
					} catch (err) {
						log(`Couldn't open the conversation${ref ? ` of ${projectKey(ref)}` : ""}: ${errorText(err)}`);
						throw new Error(`Couldn't open the chat: ${errorText(err)}`);
					}
				}
				if (projects.get(from) === ref) options.send(from, state(from, true));
				// The tab moved on (or closed) while the chat opened: nobody shows it.
				else closeIfIdle(keyOf(ref));
				return;
			}
			case "abort":
				if (current) await (await threadOf(from)).session.abort();
				return;
			case "new_chat": {
				const thread = await threadOf(from);
				await thread.session.newChat();
				thread.tracker.clear();
				// Only this project's chat starts over.
				for (const client of tabsOn(thread.key)) options.send(client, state(client, true));
				return;
			}
			case "set_model":
				if (!current) throw new Error(NO_AGENT);
				await applyToAll((s) => s.setModel(msg.provider, msg.id));
				chosenModel = { provider: msg.provider, id: msg.id };
				broadcastState(false);
				return;
			case "set_thinking":
				if (!current) throw new Error(NO_AGENT);
				await applyToAll((s) => s.setThinking(msg.level));
				chosenThinking = msg.level;
				broadcastState(false);
				return;
			case "set_agent":
				return exclusive(() => setAgent(msg.id));
			case "set_api_key":
				return exclusive(() => setApiKey(msg.key));
			case "refresh_agents":
				return exclusive(refreshAgents);
			case "set_use_library":
				return exclusive(async () => {
					await save({ ...saved, useLibrary: msg.on });
					broadcastState(false);
				});
		}
	}

	async function start(): Promise<void> {
		saved = await store.read();
		await detectAll();
		log(`Agents:\n${describeAgents()}`);
		const started = await startPreferred();
		await adopt(started);
		if (!started) log("No agent can run yet: choose one in the studio (Agent settings), or install omp or add an Anthropic API key.");
	}

	async function dispose(): Promise<void> {
		for (const watch of watches.values()) watch.close();
		watches.clear();
		await queue;
		await Promise.allSettled(opening.values());
		await adopt(null);
	}

	function clientClosed(client: Client): void {
		const before = projects.get(client);
		projects.delete(client);
		lastSeen.delete(client);
		released(before);
	}

	function tabsWith(project: ProjectId): Client[] {
		return tabsOn(projectKey(project));
	}

	function running(): RunningAgent | null {
		const thread = threads.get(NO_PROJECT);
		return current && thread ? { provider: current.provider, session: thread.session, detail: current.detail } : null;
	}

	return {
		start,
		running,
		state,
		handleMessage,
		clientClosed,
		tabsWith,
		tabFor: (project) => tabsOn(keyOf(project))[0] ?? null,
		agentBusyOn: (project) => !!threads.get(projectKey(project))?.session.state().busy,
		useLibrary: () => saved.useLibrary !== false,
		busyProjects: () => busyThreads().flatMap((t) => (t.ref ? [{ workspaceId: t.ref.workspaceId, projectId: t.ref.projectId }] : [])),
		dispose,
	};
}
