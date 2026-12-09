/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { ProjectEvent, ServerMessage } from "@design-studio/protocol";
import type { AgentToolEvent } from "../src/api";
import { createLiveEvents, type LiveEvents } from "../src/live-events";

const project = { workspaceId: "ws", projectId: "site" };
const filesEvent: ProjectEvent["event"] = { kind: "files", added: ["app/about/page.tsx"], changed: [], removed: [], by: "agent" };

function harness() {
	const live = createLiveEvents();
	const tools: AgentToolEvent[] = [];
	const projectEvents: ProjectEvent["event"][] = [];
	live.onToolEvent((e) => tools.push(e));
	live.onProjectEvent((e) => projectEvents.push(e));
	return { live, tools, projectEvents };
}

const toolStart = (id: string, name: string, args: unknown): ServerMessage => ({ type: "tool_start", id, name, args });
const toolEnd = (id: string, name: string, isError = false): ServerMessage => ({
	type: "tool_end",
	id,
	name,
	isError,
	text: "",
	images: [],
});

describe("tool events", () => {
	test("pairs a start with its end, which carries the start's arguments", () => {
		const { live, tools } = harness();
		live.handleMessage(toolStart("t1", "code_edit_file", { path: "app/page.tsx" }));
		live.handleMessage(toolEnd("t1", "code_edit_file", true));
		expect(tools).toEqual([
			{ phase: "start", id: "t1", name: "code_edit_file", args: { path: "app/page.tsx" } },
			{ phase: "end", id: "t1", name: "code_edit_file", args: { path: "app/page.tsx" }, isError: true },
		]);
	});

	test("ends calls still running when the run ends, the agent goes idle or the connection drops", () => {
		for (const finish of [
			(live: LiveEvents) => live.handleMessage({ type: "run_end", cost: 0, tokens: 0 }),
			(live: LiveEvents) => live.handleDisconnect(),
		]) {
			const { live, tools } = harness();
			live.handleMessage(toolStart("a", "code_read_file", { path: "x.ts" }));
			live.handleMessage(toolStart("b", "site_screenshot", {}));
			live.handleMessage(toolEnd("a", "code_read_file"));
			finish(live);
			expect(tools.map((t) => `${t.phase} ${t.id}`)).toEqual(["start a", "start b", "end a", "end b"]);
			expect(tools[3]?.isError).toBe(true);
			// Nothing left to end: a second finish emits nothing.
			finish(live);
			expect(tools).toHaveLength(4);
		}
	});

	test("unsubscribing stops the listener", () => {
		const live = createLiveEvents();
		const seen: string[] = [];
		const off = live.onToolEvent((e) => seen.push(e.id));
		live.handleMessage(toolStart("1", "site_pages", {}));
		off();
		live.handleMessage(toolEnd("1", "site_pages"));
		expect(seen).toEqual(["1"]);
	});
});

describe("project events", () => {
	const message = (ref: { workspaceId: string; projectId: string }): ServerMessage => ({
		type: "project_event",
		project: ref,
		event: filesEvent,
	});

	test("emits the events of the open project only", () => {
		const { live, projectEvents } = harness();
		live.setProject(project);
		live.handleMessage(message(project));
		live.handleMessage(message({ workspaceId: "ws", projectId: "other" }));
		live.handleMessage(message({ workspaceId: "other", projectId: "site" }));
		expect(projectEvents).toEqual([filesEvent]);
	});

	test("replays the latest dev and compile state to a new listener", () => {
		const live = createLiveEvents();
		live.setProject(project);
		const dev: ProjectEvent["event"] = { kind: "dev", state: "running", url: "http://localhost:4510", error: null };
		const starting: ProjectEvent["event"] = { kind: "dev", state: "starting", url: null, error: null };
		const compile: ProjectEvent["event"] = { kind: "compile", state: "ok", message: null, file: null, line: null };
		for (const event of [starting, compile, filesEvent, dev]) live.handleMessage({ type: "project_event", project, event });
		const seen: ProjectEvent["event"][] = [];
		live.onProjectEvent((e) => seen.push(e));
		expect(seen).toEqual([dev, compile]);
		// Another project: nothing to replay.
		live.setProject({ workspaceId: "ws", projectId: "other" });
		const fresh: ProjectEvent["event"][] = [];
		live.onProjectEvent((e) => fresh.push(e));
		expect(fresh).toEqual([]);
	});

	test("emits nothing without an open project", () => {
		const { live, projectEvents } = harness();
		live.handleMessage(message(project));
		expect(projectEvents).toEqual([]);
	});
});

describe("outside agents", () => {
	const outside = (
		phase: "start" | "end",
		id: string,
		overrides: Partial<{ session: string; project: typeof project; isError: boolean }> = {},
	): ServerMessage => ({
		type: "external_activity",
		project,
		session: "s1",
		client: "Claude Code",
		phase,
		id,
		name: "code_write_file",
		args: phase === "start" ? { path: "app/about/page.tsx" } : null,
		...overrides,
	});

	test("emits their calls as tool events with the client, keeping two sessions' ids apart", () => {
		const { live, tools } = harness();
		live.setProject(project);
		live.handleMessage(outside("start", "1"));
		live.handleMessage(outside("start", "1", { session: "s2" }));
		live.handleMessage(outside("end", "1"));
		expect(tools).toEqual([
			{ phase: "start", id: "s1:1", name: "code_write_file", args: { path: "app/about/page.tsx" }, client: "Claude Code" },
			{ phase: "start", id: "s2:1", name: "code_write_file", args: { path: "app/about/page.tsx" }, client: "Claude Code" },
			{ phase: "end", id: "s1:1", name: "code_write_file", args: { path: "app/about/page.tsx" }, isError: false, client: "Claude Code" },
		]);
	});

	test("ignores other projects' activity", () => {
		const { live, tools } = harness();
		live.setProject(project);
		live.handleMessage(outside("start", "1", { project: { workspaceId: "ws", projectId: "other" } }));
		expect(tools).toEqual([]);
	});

	test("the built-in agent going idle doesn't end them; their session leaving or a dropped connection does", () => {
		const { live, tools } = harness();
		live.setProject(project);
		live.handleMessage(outside("start", "1"));
		live.handleMessage(outside("start", "2", { session: "s2" }));
		live.handleMessage({ type: "run_end", cost: 0, tokens: 0 });
		expect(tools).toHaveLength(2);
		live.handleMessage({ type: "external_session", project, session: "s1", client: "Claude Code", state: "disconnected" });
		expect(tools.slice(2)).toEqual([
			{ phase: "end", id: "s1:1", name: "code_write_file", args: { path: "app/about/page.tsx" }, isError: true, client: "Claude Code" },
		]);
		live.handleDisconnect();
		expect(tools.slice(3).map((t) => `${t.phase} ${t.id} ${t.isError}`)).toEqual(["end s2:2 true"]);
	});
});
