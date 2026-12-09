/**
 * Forwards MCP messages between a local transport (stdio, for clients that only speak stdio) and the Vermilion
 * server's Streamable HTTP endpoint, unchanged: the server sees the client's own `initialize` (so the studio shows
 * the client's name) and the client sees the server's tools, prompts and instructions.
 *
 * When the server restarted (it answers 404 for the old session), the bridge starts a new session by replaying the
 * client's `initialize` and `initialized`, then sends the message again; the client never notices. When the server
 * isn't reachable, requests get an error that says how to start it.
 */
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
	isInitializedNotification,
	isInitializeRequest,
	isJSONRPCRequest,
	isJSONRPCResultResponse,
	type JSONRPCMessage,
	type JSONRPCRequest,
} from "@modelcontextprotocol/sdk/types.js";

export const DEFAULT_URL = "http://localhost:4317/mcp";

/** The server side: a Streamable HTTP client transport. */
export interface Upstream extends Transport {
	setProtocolVersion?(version: string): void;
	terminateSession?(): Promise<void>;
}

export interface BridgeOptions {
	/** The Vermilion server's MCP endpoint. */
	url: URL;
	/** The client's side (stdio). */
	local: Transport;
	/** A new connection to the server; by default a Streamable HTTP client transport. */
	upstream?: (url: URL) => Upstream;
	/** Diagnostics (stderr: stdout carries the protocol). */
	log(line: string): void;
	/** The client went away and the bridge closed. */
	onClosed?(): void;
}

export interface Bridge {
	start(): Promise<void>;
	close(): Promise<void>;
}

/** The error a request gets when the server can't take it. */
export function unreachableMessage(url: URL, err: unknown): string {
	const reason = err instanceof Error ? err.message : String(err);
	return `Can't reach Vermilion at ${url.href} (${reason}). Start Vermilion (run \`bun run dev\` in its folder) and keep it running, then try again.`;
}

export function createBridge(options: BridgeOptions): Bridge {
	const { url, local, log } = options;
	const makeUpstream = options.upstream ?? ((target: URL) => new StreamableHTTPClientTransport(target));
	let remote: Upstream | null = null;
	/** The client's handshake, replayed when the server lost the session. */
	let initialize: JSONRPCRequest | null = null;
	let initialized = false;
	let protocolVersion: string | undefined;
	/** The replayed initialize: its answer is for the bridge, not the client (which has one already). */
	let replaying: JSONRPCRequest["id"] | null = null;
	let closed = false;
	/** Messages go out one at a time, in order (a POST resolves once the server has accepted it). */
	let queue: Promise<void> = Promise.resolve();

	async function connect(): Promise<Upstream> {
		const previous = remote;
		const next = makeUpstream(url);
		remote = next;
		next.onmessage = (msg: JSONRPCMessage) => {
			if (initialize && isJSONRPCResultResponse(msg) && msg.id === initialize.id) {
				const version = msg.result.protocolVersion;
				if (typeof version === "string") {
					protocolVersion = version;
					next.setProtocolVersion?.(version);
				}
				if (replaying !== null && msg.id === replaying) {
					replaying = null;
					return;
				}
			}
			local.send(msg).catch((err: unknown) => log(`Couldn't pass a message to the client: ${String(err)}`));
		};
		next.onerror = (err) => log(`Vermilion: ${err.message}`);
		if (previous) {
			previous.onmessage = undefined;
			await previous.close().catch(() => {});
		}
		await next.start();
		return next;
	}

	/** A new server session with the client's handshake. */
	async function resume(handshake: JSONRPCRequest): Promise<Upstream> {
		const next = await connect();
		replaying = handshake.id;
		await next.send(handshake);
		if (protocolVersion) next.setProtocolVersion?.(protocolVersion);
		if (initialized) await next.send({ jsonrpc: "2.0", method: "notifications/initialized" });
		return next;
	}

	async function forward(msg: JSONRPCMessage): Promise<void> {
		if (isJSONRPCRequest(msg) && isInitializeRequest(msg)) {
			initialize = msg;
			initialized = false;
			await connect();
		} else if (isInitializedNotification(msg)) initialized = true;
		const target = remote ?? (await connect());
		try {
			await target.send(msg);
			return;
		} catch (err) {
			let failure = err;
			if (err instanceof StreamableHTTPError && err.code === 404 && initialize && msg !== initialize) {
				log("Vermilion restarted: starting a new session.");
				try {
					await (await resume(initialize)).send(msg);
					return;
				} catch (retryErr) {
					failure = retryErr;
				}
			}
			if (isJSONRPCRequest(msg)) {
				await local.send({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: unreachableMessage(url, failure) } });
			} else log(unreachableMessage(url, failure));
		}
	}

	async function close(): Promise<void> {
		if (closed) return;
		closed = true;
		await queue;
		const last = remote;
		remote = null;
		if (last) {
			// Ends the server's session at once, so the studio shows the agent as gone.
			await last.terminateSession?.().catch(() => {});
			await last.close().catch(() => {});
		}
		options.onClosed?.();
	}

	async function start(): Promise<void> {
		local.onmessage = (msg) => {
			if (closed) return;
			queue = queue.then(() => forward(msg)).catch((err: unknown) => log(`Couldn't forward a message: ${String(err)}`));
		};
		local.onerror = (err) => log(`Client: ${err.message}`);
		local.onclose = () => void close();
		await local.start();
	}

	return { start, close };
}
