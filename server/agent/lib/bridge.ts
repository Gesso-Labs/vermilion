/**
 * The bridge between the agent and the studio tab(s): design tool calls go to the tab that sent the
 * latest prompt over its WebSocket and resolve when that tab answers. Transcript events go to every tab.
 */
import type { ServerWebSocket } from "bun";

export type Client = ServerWebSocket<{ id: number }>;

export interface StudioImage {
	data: string;
	mimeType: string;
}

export interface StudioResult {
	text: string;
	images?: StudioImage[];
	details?: unknown;
}

interface PendingCall {
	resolve: (result: StudioResult) => void;
	reject: (error: Error) => void;
	timer: Timer;
	client: Client;
}

const TOOL_TIMEOUT_MS = 120_000;
const clients = new Set<Client>();
const pending = new Map<string, PendingCall>();
/** The tab design tools run in: the one that sent the latest prompt (else the newest connection). */
let active: Client | null = null;

export function broadcast(msg: unknown) {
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

/** Runs a design tool in the studio and resolves with its result. */
export function callStudio(name: string, args: unknown, signal?: AbortSignal): Promise<StudioResult> {
	const client = active;
	if (!client) throw new Error("The Design Studio isn't open. Ask the user to open the studio in the browser and keep that tab open.");
	const id = crypto.randomUUID();
	const { promise, resolve, reject } = Promise.withResolvers<StudioResult>();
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
	client.send(JSON.stringify({ type: "tool_call", id, name, args }));
	return promise;
}

/** Settles a pending call with the studio's `tool_result` reply. */
export function settleToolCall(id: string, result: StudioResult | undefined, error: string | undefined) {
	const call = pending.get(id);
	if (!call) return;
	pending.delete(id);
	clearTimeout(call.timer);
	if (error) call.reject(new Error(error));
	else call.resolve(result ?? { text: "Done." });
}
