/* The WebSocket to the agent server, DOM-free so it is unit-testable: parses and validates what the server
   sends, detects another protocol version (and then stops reconnecting), reconnects after a lost
   connection, and announces the open project (`set_project`) on every connect, before anything else. */
import { type ClientMessage, ServerMessage } from "@design-studio/protocol";
import type { StartOptions } from "../api";
import { protocolMismatch } from "./agent-store";

export type ProjectRef = NonNullable<StartOptions["projectRef"]>;

/** One transport connection (a WebSocket in the browser). */
export interface SocketConnection {
	send(data: string): void;
	close(): void;
	isOpen(): boolean;
}

export interface SocketHandlers {
	open(): void;
	message(data: unknown): void;
	close(): void;
}

/** Opens a connection to `url` and reports its events to `handlers`. */
export type OpenSocket = (url: string, handlers: SocketHandlers) => SocketConnection;

export interface AgentSocketOptions {
	url: string;
	open: OpenSocket;
	/** Sent as `set_project` right after every successful connect (null without one): the server answers with its chat. */
	projectRef?: ProjectRef;
	/** Delay before reconnecting after a lost connection. */
	reconnectMs?: number;
	/** Runs `fn` after `ms` (setTimeout by default). */
	schedule?: (fn: () => void, ms: number) => void;
	/** Connected (`set_project` already sent). */
	onOpen(): void;
	/** A valid server message. */
	onMessage(msg: ServerMessage): void;
	/** The server speaks another protocol version (0: unknown); the socket closes and doesn't reconnect. */
	onIncompatible(serverVersion: number): void;
	/** The connection closed or couldn't be made; a reconnect is scheduled. */
	onClose(): void;
}

export interface AgentSocket {
	/** Opens the first connection. */
	connect(): void;
	/** Sends a message; false while disconnected. */
	send(msg: ClientMessage): boolean;
}

export function createAgentSocket(options: AgentSocketOptions): AgentSocket {
	const { url, projectRef, reconnectMs = 2000, schedule = (fn, ms) => void setTimeout(fn, ms) } = options;
	let current: SocketConnection | null = null;

	const send = (msg: ClientMessage) => {
		if (!current?.isOpen()) return false;
		current.send(JSON.stringify(msg));
		return true;
	};

	function connect() {
		let incompatible = false;
		const conn = options.open(url, {
			open() {
				conn.send(JSON.stringify({ type: "set_project", project: projectRef ?? null } satisfies ClientMessage));
				options.onOpen();
			},
			message(data) {
				if (typeof data !== "string" || incompatible) return;
				let raw: unknown;
				try {
					raw = JSON.parse(data);
				} catch {
					console.warn("Ignored a message from the agent server that isn't JSON");
					return;
				}
				// Checked before validation: another version's `state` doesn't match this version's schema at all.
				const otherVersion = protocolMismatch(raw);
				if (otherVersion !== null) {
					incompatible = true;
					conn.close();
					options.onIncompatible(otherVersion);
					return;
				}
				const parsed = ServerMessage.safeParse(raw);
				if (!parsed.success) {
					console.warn("Ignored an invalid message from the agent server", parsed.error.issues);
					return;
				}
				options.onMessage(parsed.data);
			},
			close() {
				if (current === conn) current = null;
				if (incompatible) return; // reconnecting can't fix a version mismatch
				options.onClose();
				schedule(connect, reconnectMs);
			},
		});
		current = conn;
	}

	return { connect, send };
}
