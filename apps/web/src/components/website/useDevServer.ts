"use client";

import type { DevServer } from "@design-studio/workspace";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDevServer, startDevServer, stopDevServer } from "@/lib/api";
import { errorMessage } from "../workspace/WorkspaceContext";
import type { DevEvent } from "./live";

export interface DevServerView {
	/** The latest state the local server reported; null until the first answer. */
	server: DevServer | null;
	/** A request that failed (the local server is offline, the start request broke off…), shown when the dev server isn't running. */
	requestError: string | null;
	start(): void;
	/** Stops the dev server, then starts it again. */
	restart(): void;
	/** A live `dev` event: the new state. */
	applyState(event: DevEvent): void;
	/** A live `log` event: new output lines. */
	appendLog(lines: readonly string[]): void;
	/** The preview ran before in this tab (or went back to installing): the stage says "Restarting the preview". */
	restarting: boolean;
}

/** Lines kept for the log drawer (the server's own ring buffer holds 200). */
const LOG_LINES = 400;

const busy = (server: DevServer | null) => server?.state === "installing" || server?.state === "starting";

/**
 * The log to keep when the dev server moves to `next`: a new start (or a step back to installing, when packages are
 * added) begins a new log, so the stage never shows the output of an earlier start under the current step.
 */
export function logAfter(server: DevServer, next: DevServer["state"]): string[] {
	if (next === server.state) return server.log;
	if (next === "installing") return [];
	if (next === "starting" && !busy(server)) return [];
	return server.log;
}

/**
 * The project's dev server: started when the editor opens (the local server installs dependencies first if needed).
 * While `live` (the agent connection is online), the server pushes its state and log as project events; otherwise
 * it's polled: every second while it starts or while `watchLog` (the log drawer) is open, every few seconds while it
 * runs so a crash shows up.
 */
export function useDevServer(workspaceId: string, projectId: string, watchLog: boolean, live: boolean): DevServerView {
	const [server, setServer] = useState<DevServer | null>(null);
	const [requestError, setRequestError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);

	const refresh = useCallback(async () => {
		try {
			const next = await getDevServer(workspaceId, projectId);
			if (alive.current) setServer(next);
			return next;
		} catch (err) {
			if (alive.current) setRequestError(errorMessage(err));
			return null;
		}
	}, [workspaceId, projectId]);

	const run = useCallback(
		async (action: () => Promise<DevServer>) => {
			setPending(true);
			setRequestError(null);
			setServer((s) => (s ? { ...s, state: "starting", url: null, error: null, log: logAfter(s, "starting") } : s));
			try {
				const next = await action();
				// Keep the log lines that streamed in meanwhile when the answer has fewer.
				if (alive.current) setServer((s) => (s && s.log.length > next.log.length ? { ...next, log: s.log } : next));
			} catch (err) {
				// The start request can break off while the server keeps installing: the next state tells.
				if (alive.current) setRequestError(errorMessage(err));
				await refresh();
			} finally {
				if (alive.current) setPending(false);
			}
		},
		[refresh],
	);

	const start = useCallback(() => void run(() => startDevServer(workspaceId, projectId)), [run, workspaceId, projectId]);
	const restart = useCallback(
		() =>
			void run(async () => {
				await stopDevServer(workspaceId, projectId);
				return startDevServer(workspaceId, projectId);
			}),
		[run, workspaceId, projectId],
	);

	// Open: start it unless it already runs (or is starting for another tab).
	useEffect(() => {
		let cancelled = false;
		void refresh().then((current) => {
			if (!cancelled && current && (current.state === "stopped" || current.state === "failed")) start();
		});
		return () => {
			cancelled = true;
		};
	}, [refresh, start]);

	// Back online after missing events: catch up once, and start it again if the local server restarted meanwhile.
	/** null until the connection was first online (opening is handled above). */
	const wasLive = useRef<boolean | null>(null);
	useEffect(() => {
		if (live && wasLive.current === false) {
			void refresh().then((current) => {
				if (current?.state === "stopped") start();
			});
		}
		if (live || wasLive.current !== null) wasLive.current = live;
	}, [live, refresh, start]);

	const fast = pending || busy(server) || watchLog;
	const polling = !live && (fast || server?.state === "running");
	useEffect(() => {
		if (!polling) return;
		const timer = window.setInterval(() => void refresh(), fast ? 1000 : 4000);
		return () => window.clearInterval(timer);
	}, [polling, fast, refresh]);

	const applyState = useCallback((event: DevEvent) => {
		setServer((s) => ({ state: event.state, url: event.url, error: event.error, log: s ? logAfter(s, event.state) : [] }));
	}, []);
	const appendLog = useCallback((lines: readonly string[]) => {
		if (lines.length === 0) return;
		setServer((s) => (s ? { ...s, log: [...s.log, ...lines].slice(-LOG_LINES) } : s));
	}, []);

	// Once the preview ran (or a start went back to installing), a new start is a restart.
	const [restarting, setRestarting] = useState(false);
	const state = server?.state;
	const previous = useRef(state);
	useEffect(() => {
		if (state === "running" || (state === "installing" && previous.current === "starting")) setRestarting(true);
		previous.current = state;
	}, [state]);

	const healthy = server?.state === "running" || busy(server) || pending;
	return { server, requestError: healthy ? null : requestError, start, restart, applyState, appendLog, restarting };
}
