/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { type ClientMessage, PROTOCOL_VERSION } from "@design-studio/protocol";
import { type AgentSocketOptions, createAgentSocket, type ProjectRef, type SocketHandlers } from "../src/agent/agent-socket";

interface FakeConnection {
	handlers: SocketHandlers;
	sent: ClientMessage[];
	open: boolean;
}

/** An agent socket over a fake transport: connections open/close only when the test says so. */
function harness(projectRef?: ProjectRef) {
	const connections: FakeConnection[] = [];
	const scheduled: (() => void)[] = [];
	const events: string[] = [];
	const options: AgentSocketOptions = {
		url: "ws://localhost:4317/ws",
		projectRef,
		open(_url, handlers) {
			const conn: FakeConnection = { handlers, sent: [], open: false };
			connections.push(conn);
			return {
				send: (data) => conn.sent.push(JSON.parse(data)),
				close() {
					conn.open = false;
					handlers.close();
				},
				isOpen: () => conn.open,
			};
		},
		schedule: (fn) => scheduled.push(fn),
		onOpen: () => events.push("open"),
		onMessage: (msg) => events.push(msg.type),
		onIncompatible: (version) => events.push(`incompatible ${version}`),
		onClose: () => events.push("close"),
	};
	const socket = createAgentSocket(options);
	const openLatest = () => {
		const conn = connections.at(-1);
		if (!conn) throw new Error("no connection");
		conn.open = true;
		conn.handlers.open();
		return conn;
	};
	return { socket, connections, scheduled, events, openLatest };
}

const ref: ProjectRef = { workspaceId: "ws-1", projectId: "site-1", type: "website" };

describe("createAgentSocket", () => {
	test("announces the project first on every (re)connect, before any prompt", () => {
		const h = harness(ref);
		h.socket.connect();
		expect(h.socket.send({ type: "abort" })).toBe(false); // not open yet
		const first = h.openLatest();
		expect(h.socket.send({ type: "prompt", text: "Hi", images: [] })).toBe(true);
		expect(first.sent).toEqual([
			{ type: "set_project", project: ref },
			{ type: "prompt", text: "Hi", images: [] },
		]);
		expect(h.events).toEqual(["open"]);

		first.open = false;
		first.handlers.close();
		expect(h.events).toEqual(["open", "close"]);
		expect(h.scheduled).toHaveLength(1);
		h.scheduled[0]?.();
		const second = h.openLatest();
		expect(h.connections).toHaveLength(2);
		expect(second.sent).toEqual([{ type: "set_project", project: ref }]);
	});

	test("announces no project (null) without a project ref, so the tab gets the chat without a project", () => {
		const h = harness();
		h.socket.connect();
		const conn = h.openLatest();
		expect(conn.sent).toEqual([{ type: "set_project", project: null }]);
		h.socket.send({ type: "new_chat" });
		expect(conn.sent).toEqual([{ type: "set_project", project: null }, { type: "new_chat" }]);
	});

	test("stops reconnecting when the server speaks another protocol version", () => {
		const h = harness(ref);
		h.socket.connect();
		const conn = h.openLatest();
		conn.handlers.message(JSON.stringify({ type: "state", protocol: PROTOCOL_VERSION - 1 }));
		expect(h.events).toEqual(["open", `incompatible ${PROTOCOL_VERSION - 1}`]);
		expect(conn.open).toBe(false);
		expect(h.scheduled).toHaveLength(0);
	});

	test("passes valid messages on and ignores invalid ones", () => {
		const h = harness();
		h.socket.connect();
		const conn = h.openLatest();
		conn.handlers.message("not json");
		conn.handlers.message(JSON.stringify({ type: "text_delta" }));
		conn.handlers.message(JSON.stringify({ type: "text_delta", delta: "Hello" }));
		expect(h.events).toEqual(["open", "text_delta"]);
	});
});
