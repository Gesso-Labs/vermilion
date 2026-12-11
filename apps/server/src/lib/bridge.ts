/**
 * The bridge between the agents and the studio tab(s): a design tool call goes to a tab that has the agent's project
 * open (the hub picks it for the built-in agent, an outside agent's MCP session picks its own) over its WebSocket; each
 * call resolves when that tab answers.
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

export function broadcast(msg: ServerMessage) {
	const s = JSON.stringify(msg);
	for (const c of clients) c.send(s);
}

export function addClient(client: Client) {
	clients.add(client);
}

export function removeClient(client: Client) {
	clients.delete(client);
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
