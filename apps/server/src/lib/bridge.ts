/**
 * The bridge between the agents and the studio tab(s): the built-in agent's design tool calls go to the tab that sent
 * the latest prompt over its WebSocket, an outside agent's (MCP) to a tab it picks; each call resolves when that tab
 * answers. Transcript events go to every tab.
 */
import type { ServerMessage, ToolOutput } from "@design-studio/protocol";
import type { ServerWebSocket } from "bun";

/** A studio tab; `origin` is the studio's origin it connected from (checked against the allowed origins). */
export type Client = ServerWebSocket<{ id: number; origin: string }>;

interface PendingCall {
	resolve: (result: ToolOutput) => void;
	reject: (error: Error) => void;
	timer: Timer;
	client: Client;
}

const TOOL_TIMEOUT_MS = 120_000;
const clients = new Set<Client>();
const pending = new Map<string, PendingCall>();
/** The tab design tools run in: the one that sent the latest prompt (else the newest connection). */
let active: Client | null = null;

export function broadcast(msg: ServerMessage) {
	const s = JSON.stringify(msg);
	for (const c of clients) c.send(s);
}

export function addClient(client: Client) {
	clients.add(client);
	active ??= client;
}

/** The tab that sends a prompt owns the agent's edits for that run. */
export function setActiveClient(client: Client) {
	active = client;
}

export function removeClient(client: Client) {
	clients.delete(client);
	if (active === client) active = [...clients].at(-1) ?? null;
	for (const [id, call] of pending) {
		if (call.client !== client) continue;
		pending.delete(id);
		clearTimeout(call.timer);
		call.reject(new Error("The Design Studio tab was closed or reloaded."));
	}
}

/** The newest connected tab, or null when no studio tab is open. */
export function newestClient(): Client | null {
	return [...clients].at(-1) ?? null;
}

/** Runs a design tool in the active studio tab (the built-in agent's) and resolves with its result. */
export function callStudio(name: string, args: unknown, signal?: AbortSignal): Promise<ToolOutput> {
	if (!active) throw new Error("The Design Studio isn't open. Ask the user to open the studio in the browser and keep that tab open.");
	return callClient(active, name, args, signal);
}

/** Runs a design tool in this studio tab and resolves with its result. */
export function callClient(client: Client, name: string, args: unknown, signal?: AbortSignal): Promise<ToolOutput> {
	const id = crypto.randomUUID();
	const { promise, resolve, reject } = Promise.withResolvers<ToolOutput>();
	const timer = setTimeout(() => {
		pending.delete(id);
		reject(new Error(`The studio didn't answer ${name} within ${TOOL_TIMEOUT_MS / 1000} s.`));
	}, TOOL_TIMEOUT_MS);
	pending.set(id, { resolve, reject, timer, client });
	signal?.addEventListener(
		"abort",
		() => {
			if (!pending.delete(id)) return;
			clearTimeout(timer);
			reject(new Error("Aborted"));
		},
		{ once: true },
	);
	const call: ServerMessage = { type: "tool_call", id, name, args };
	client.send(JSON.stringify(call));
	return promise;
}

/** Settles a pending call with the studio's `tool_result` reply. */
export function settleToolCall(id: string, result: ToolOutput | undefined, error: string | undefined) {
	const call = pending.get(id);
	if (!call) return;
	pending.delete(id);
	clearTimeout(call.timer);
	if (error) call.reject(new Error(error));
	else call.resolve(result ?? { text: "Done." });
}
