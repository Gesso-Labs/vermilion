/* Live events for the React shell (StudioApi.agent.onToolEvent, StudioApi.onProjectEvent), routed from the agent
   socket's messages. DOM-free so it is unit-testable: agent-panel.ts feeds it every server message and connection loss.
   Outside agents' tool calls (`external_activity`) come out as tool events too, with their `client` set. */
import type { ProjectEvent, ServerMessage } from "@design-studio/protocol";
import type { AgentToolEvent } from "./api";

type ProjectRef = { workspaceId: string; projectId: string };
type ProjectEventBody = ProjectEvent["event"];

export interface LiveEvents {
	onToolEvent(listener: (event: AgentToolEvent) => void): () => void;
	/**
	 * A new listener first gets the latest `dev` and `compile` events of the open project (the server sends them right
	 * after `set_project`, usually before the shell subscribes), then every event as it comes.
	 */
	onProjectEvent(listener: (event: ProjectEventBody) => void): () => void;
	/** The project this page has open; project events of any other project are dropped. */
	setProject(project: ProjectRef | null): void;
	/** A valid server message. */
	handleMessage(msg: ServerMessage): void;
	/** The connection dropped: tool calls still running won't report their end. */
	handleDisconnect(): void;
}

function listeners<T>() {
	const set = new Set<(value: T) => void>();
	return {
		on(listener: (value: T) => void) {
			set.add(listener);
			return () => {
				set.delete(listener);
			};
		},
		emit(value: T) {
			for (const listener of [...set]) listener(value);
		},
	};
}

export function createLiveEvents(): LiveEvents {
	const tools = listeners<AgentToolEvent>();
	const projectEvents = listeners<ProjectEventBody>();
	let project: ProjectRef | null = null;
	/** The latest state-like events of the open project, replayed to new listeners. */
	const latest: { dev: ProjectEventBody | null; compile: ProjectEventBody | null } = { dev: null, compile: null };
	/** Calls that started and haven't ended, with their arguments (the server's `tool_end` doesn't repeat them). */
	const running = new Map<string, { name: string; args: unknown }>();
	/** Outside agents' calls still running, by emitted id, with their session. */
	const outside = new Map<string, { name: string; args: unknown; session: string; client: string }>();
	const isOpen = (ref: ProjectRef) => !!project && ref.workspaceId === project.workspaceId && ref.projectId === project.projectId;

	/** Ends every call still running (the run ended or the connection dropped without their `tool_end`). */
	const endRunning = () => {
		const open = [...running];
		running.clear();
		for (const [id, { name, args }] of open) tools.emit({ phase: "end", id, name, args, isError: true });
	};
	/** Ends the outside calls still running of one session (null: every session). */
	const endOutside = (session: string | null) => {
		for (const [id, call] of [...outside]) {
			if (session !== null && call.session !== session) continue;
			outside.delete(id);
			tools.emit({ phase: "end", id, name: call.name, args: call.args, isError: true, client: call.client });
		}
	};

	return {
		onToolEvent: tools.on,
		onProjectEvent(listener) {
			for (const event of [latest.dev, latest.compile]) if (event) listener(event);
			return projectEvents.on(listener);
		},
		setProject(next) {
			project = next ? { workspaceId: next.workspaceId, projectId: next.projectId } : null;
			latest.dev = null;
			latest.compile = null;
		},
		handleMessage(msg) {
			switch (msg.type) {
				case "tool_start":
					running.set(msg.id, { name: msg.name, args: msg.args });
					tools.emit({ phase: "start", id: msg.id, name: msg.name, args: msg.args });
					break;
				case "tool_end": {
					const started = running.get(msg.id);
					running.delete(msg.id);
					tools.emit({ phase: "end", id: msg.id, name: msg.name, args: started?.args ?? null, isError: msg.isError });
					break;
				}
				case "run_end":
					endRunning();
					break;
				case "state":
					if (!msg.busy) endRunning();
					break;
				case "project_event":
					if (isOpen(msg.project)) {
						if (msg.event.kind === "dev") latest.dev = msg.event;
						else if (msg.event.kind === "compile") latest.compile = msg.event;
						projectEvents.emit(msg.event);
					}
					break;
				case "external_activity": {
					if (!isOpen(msg.project)) break;
					// Ids are per session: keep two sessions' (and the built-in agent's) calls apart.
					const id = `${msg.session}:${msg.id}`;
					if (msg.phase === "start") {
						outside.set(id, { name: msg.name, args: msg.args, session: msg.session, client: msg.client });
						tools.emit({ phase: "start", id, name: msg.name, args: msg.args, client: msg.client });
					} else {
						const started = outside.get(id);
						outside.delete(id);
						tools.emit({
							phase: "end",
							id,
							name: msg.name,
							args: started?.args ?? msg.args,
							isError: msg.isError ?? false,
							client: msg.client,
						});
					}
					break;
				}
				case "external_session":
					if (msg.state === "disconnected" && isOpen(msg.project)) endOutside(msg.session);
					break;
			}
		},
		handleDisconnect() {
			endRunning();
			endOutside(null);
		},
	};
}

/** The live events of this page. */
export const liveEvents = createLiveEvents();
