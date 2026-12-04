"use client";

import type { DevServer } from "@design-studio/workspace";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDevServer, startDevServer, stopDevServer } from "@/lib/api";
import { errorMessage } from "../workspace/WorkspaceContext";

export interface DevServerView {
	/** The latest state the local server reported; null until the first answer. */
	server: DevServer | null;
	/** A request that failed (the local server is offline, the start request broke off…), shown when the dev server isn't running. */
	requestError: string | null;
	start(): void;
	/** Stops the dev server, then starts it again. */
	restart(): void;
}

const busy = (server: DevServer | null) => server?.state === "installing" || server?.state === "starting";

/**
 * The project's dev server: started when the editor opens (the local server installs dependencies first if needed),
 * then polled for its state and log: every second while it starts or while `watchLog` (the log drawer) is open,
 * every few seconds while it runs so a crash shows up.
 */
export function useDevServer(workspaceId: string, projectId: string, watchLog: boolean): DevServerView {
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
			setServer((s) => (s ? { ...s, state: "starting", url: null, error: null } : s));
			try {
				const next = await action();
				if (alive.current) setServer(next);
			} catch (err) {
				// The start request can break off while the server keeps installing: the next poll tells.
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

	const fast = pending || busy(server) || watchLog;
	const watching = fast || server?.state === "running";
	useEffect(() => {
		if (!watching) return;
		const timer = window.setInterval(() => void refresh(), fast ? 1000 : 4000);
		return () => window.clearInterval(timer);
	}, [watching, fast, refresh]);

	const healthy = server?.state === "running" || busy(server) || pending;
	return { server, requestError: healthy ? null : requestError, start, restart };
}
