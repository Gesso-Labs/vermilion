/**
 * Forwards MCP messages between a local transport (stdio, for clients that only speak stdio) and the Vermilion
 * server's Streamable HTTP endpoint, unchanged: the server sees the client's own `initialize` (so the studio shows
 * the client's name) and the client sees the server's tools, prompts and instructions.
 *
 * When the server restarted (it answers 404 for the old session), the bridge starts a new session by replaying the
 * client's `initialize` and `initialized`, then sends the message again; the client never notices.
 *
 * When Vermilion isn't running at all, the bridge still connects: it answers the handshake itself and offers one
 * tool, `vermilion_setup`, which says how to install and start Vermilion (and starts it from VERMILION_DIR when that
 * names a checkout). It keeps trying the server; once it answers, the bridge opens a session with the client's
 * handshake and tells the client its tools changed, so the client fetches Vermilion's real tools.
 */
import { StreamableHTTPClientTransport, StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
	type CallToolResult,
	type InitializeRequest,
	type InitializeResult,
	isInitializedNotification,
	isInitializeRequest,
	isJSONRPCRequest,
	isJSONRPCResultResponse,
	type JSONRPCMessage,
	type JSONRPCRequest,
	LATEST_PROTOCOL_VERSION,
	type Result,
	SUPPORTED_PROTOCOL_VERSIONS,
	type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { version } from "../package.json";
import type { Launch } from "./launch.ts";

export const DEFAULT_URL = "http://localhost:4317/mcp";
export const REPOSITORY = "https://github.com/Gesso-Labs/vermilion";
/** How often the bridge tries the server while Vermilion isn't running. */
export const RETRY_MS = 3000;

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
	/** Starts Vermilion (from VERMILION_DIR); called once, the first time the server can't be reached. */
	launch?: () => Launch;
	/** How often to try the server while it isn't running (default {@link RETRY_MS}). */
	retryMs?: number;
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
	// Vermilion answers but has no MCP endpoint: it's older than MCP support.
	if (err instanceof StreamableHTTPError && err.code === 404) {
		return `Vermilion at ${url.href} is running but has no MCP endpoint: it's older than MCP support. Update it (\`git pull && bun install\` in its folder) and restart it, then try again.`;
	}
	const reason = err instanceof Error ? err.message : String(err);
	return `Can't reach Vermilion at ${url.href} (${reason}). Start Vermilion (run \`bun run dev\` in its folder) and keep it running, then try again.`;
}

export const SETUP_TOOL: Tool = {
	name: "vermilion_setup",
	title: "Set up Vermilion",
	description:
		"Vermilion isn't running. Returns how to install and start it (or that it's starting). Its design and build tools appear once it runs.",
	inputSchema: { type: "object", properties: {} },
	annotations: { readOnlyHint: true, openWorldHint: false },
};

const INSTALL = `git clone ${REPOSITORY} && cd vermilion && bun install && bun run dev`;

/** What `vermilion_setup` returns. */
export function setupText(url: URL, launch: Launch): string {
	const comeBack = "Vermilion's tools appear in this session as soon as it answers: no need to restart your agent.";
	if (launch.state === "starting")
		return [
			`Vermilion wasn't running at ${url.href}, so it's starting from ${launch.dir} (\`bun run dev\`; its output goes to ${launch.log}).`,
			`It usually takes under a minute. ${comeBack} If it doesn't come up, check the log.`,
		].join("\n\n");
	const lines = [
		`Vermilion isn't running at ${url.href}. Vermilion is an open-source design and build studio (${REPOSITORY}): this MCP server connects your agent to it while it runs on this computer.`,
	];
	if (launch.state === "invalid")
		lines.push(`VERMILION_DIR is set to ${launch.dir}, but that isn't a Vermilion checkout (${launch.reason}).`);
	if (launch.state === "failed") lines.push(`Starting it from ${launch.dir} failed: ${launch.error}`);
	lines.push(
		`To install and start it (it needs Bun, https://bun.sh):\n\n    ${INSTALL}\n\nKeep it running; the studio opens at http://localhost:3001. ${comeBack}`,
		`If it's installed already, run \`bun run dev\` in its folder. To have this MCP server start Vermilion itself next time, set VERMILION_DIR to that folder in the server's environment (your agent's MCP config).`,
	);
	return lines.join("\n\n");
}

function offlineInstructions(url: URL, launch: Launch): string {
	if (launch.state === "starting")
		return `Vermilion is starting (from ${launch.dir}); its tools appear once it's up. Call vermilion_setup for details.`;
	return `Vermilion isn't running (nothing answers at ${url.href}). Call vermilion_setup to see how to install and start it; Vermilion's tools appear once it runs.`;
}

export function createBridge(options: BridgeOptions): Bridge {
	const { url, local, log } = options;
	const makeUpstream = options.upstream ?? ((target: URL) => new StreamableHTTPClientTransport(target));
	const retryMs = options.retryMs ?? RETRY_MS;
	let remote: Upstream | null = null;
	/** The client's handshake, replayed when the server lost the session. */
	let initialize: JSONRPCRequest | null = null;
	let initialized = false;
	let protocolVersion: string | undefined;
	/** The replayed initialize: its answer is for the bridge, not the client (which has one already). */
	let replaying: JSONRPCRequest["id"] | null = null;
	let closed = false;
	/** Vermilion isn't running: the bridge answers the client itself and keeps trying the server. */
	let offline = false;
	let launched: Launch | null = null;
	let retry: NodeJS.Timeout | undefined;
	/** Messages go out one at a time, in order (a POST resolves once the server has accepted it). */
	let queue: Promise<void> = Promise.resolve();

	const enqueue = (work: () => Promise<void>) => {
		queue = queue.then(work).catch((err: unknown) => log(`Couldn't forward a message: ${String(err)}`));
	};

	async function drop(): Promise<void> {
		const last = remote;
		remote = null;
		if (!last) return;
		last.onmessage = undefined;
		await last.close().catch(() => {});
	}

	async function connect(): Promise<Upstream> {
		const previous = remote;
		const next = makeUpstream(url);
		remote = next;
		next.onmessage = (msg: JSONRPCMessage) => {
			if (initialize && isJSONRPCResultResponse(msg) && msg.id === initialize.id) {
				const negotiated = msg.result.protocolVersion;
				if (typeof negotiated === "string") {
					protocolVersion = negotiated;
					next.setProtocolVersion?.(negotiated);
				}
				if (replaying !== null && msg.id === replaying) {
					replaying = null;
					return;
				}
			}
			local.send(msg).catch((err: unknown) => log(`Couldn't pass a message to the client: ${String(err)}`));
		};
		// While Vermilion is down, every try fails the same way: not worth a line each.
		next.onerror = (err) => {
			if (!offline) log(`Vermilion: ${err.message}`);
		};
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

	function scheduleRetry(): void {
		if (closed || retry) return;
		retry = setTimeout(() => {
			retry = undefined;
			enqueue(reconnect);
		}, retryMs);
	}

	async function goOffline(): Promise<Launch> {
		offline = true;
		await drop();
		if (!launched) {
			launched = options.launch?.() ?? { state: "unset" };
			if (launched.state === "starting") log(`Vermilion isn't running: starting it from ${launched.dir} (log: ${launched.log}).`);
			else log(`Vermilion isn't running at ${url.href}: offering vermilion_setup until it is.`);
		}
		scheduleRetry();
		return launched;
	}

	/** Vermilion answers now: a session with the client's handshake, and the client fetches the real tools. */
	async function reconnect(): Promise<void> {
		if (closed || !offline || !initialize) return;
		try {
			await resume(initialize);
		} catch {
			await drop();
			scheduleRetry();
			return;
		}
		offline = false;
		log("Vermilion is running: connected.");
		await local.send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
		await local.send({ jsonrpc: "2.0", method: "notifications/prompts/list_changed" });
	}

	const reply = (id: JSONRPCRequest["id"], result: Result) => local.send({ jsonrpc: "2.0", id, result });

	async function answerInitialize(handshake: InitializeRequest & JSONRPCRequest, launch: Launch): Promise<void> {
		const requested = handshake.params.protocolVersion;
		protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION;
		const result: InitializeResult = {
			protocolVersion,
			// What the real server offers, so the client listens for both lists changing.
			capabilities: { tools: { listChanged: true }, prompts: { listChanged: true } },
			serverInfo: { name: "vermilion", title: "Vermilion", version },
			instructions: offlineInstructions(url, launch),
		};
		await reply(handshake.id, result);
	}

	/** The client's messages while Vermilion isn't running. */
	async function answerOffline(msg: JSONRPCMessage, launch: Launch): Promise<void> {
		// Notifications (initialized, cancelled, …) have no one to go to.
		if (!isJSONRPCRequest(msg)) return;
		switch (msg.method) {
			case "ping":
				return reply(msg.id, {});
			case "tools/list":
				return reply(msg.id, { tools: [SETUP_TOOL] });
			case "prompts/list":
				return reply(msg.id, { prompts: [] });
			case "tools/call": {
				const name = msg.params?.name;
				const text = setupText(url, launch);
				const result: CallToolResult =
					name === SETUP_TOOL.name
						? { content: [{ type: "text", text }] }
						: {
								content: [{ type: "text", text: `Vermilion isn't running, so ${String(name)} isn't available yet.\n\n${text}` }],
								isError: true,
							};
				return reply(msg.id, result);
			}
			default:
				return local.send({
					jsonrpc: "2.0",
					id: msg.id,
					error: { code: -32000, message: `Vermilion isn't running (${url.href}). Call vermilion_setup to see how to start it.` },
				});
		}
	}

	async function forward(msg: JSONRPCMessage): Promise<void> {
		const handshake = isJSONRPCRequest(msg) && isInitializeRequest(msg) ? msg : null;
		if (handshake) {
			initialize = handshake;
			initialized = false;
			offline = false;
			await connect();
		} else if (isInitializedNotification(msg)) initialized = true;
		if (offline && launched) return answerOffline(msg, launched);
		const target = remote ?? (await connect());
		try {
			await target.send(msg);
			return;
		} catch (err) {
			let failure = err;
			// Nothing answered (an HTTP error means something did): Vermilion isn't running.
			if (handshake && !(err instanceof StreamableHTTPError)) return answerInitialize(handshake, await goOffline());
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
		clearTimeout(retry);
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
			enqueue(() => forward(msg));
		};
		local.onerror = (err) => log(`Client: ${err.message}`);
		local.onclose = () => void close();
		await local.start();
	}

	return { start, close };
}
