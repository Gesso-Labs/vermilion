"use client";

import type { ServerStatus } from "@design-studio/workspace";
import { useCallback, useEffect, useRef, useState } from "react";
import { getStatus } from "@/lib/api";

export type StatusState = { kind: "loading" } | { kind: "offline" } | { kind: "ok"; status: ServerStatus };

/** While the agent works or the preview browser installs, the status is read this often… */
const BUSY_POLL_MS = 3000;
/** …otherwise this often (and never while the tab is hidden). */
const IDLE_POLL_MS = 10_000;

const active = (state: StatusState) =>
	state.kind === "ok" && (state.status.busyProjects.length > 0 || state.status.renderer.state === "installing");

/**
 * The local server's status (`GET /api/status`): the agent, the projects it is building in and the preview browser.
 * Polled every few seconds while something is under way, less often otherwise, not at all in a hidden tab (a tab that
 * comes back reads it at once). `refresh` reads it now, e.g. right after starting the browser install.
 */
export function useServerStatus(): { state: StatusState; refresh(): void } {
	const [state, setState] = useState<StatusState>({ kind: "loading" });
	const timer = useRef<number | undefined>(undefined);
	const alive = useRef(true);

	const poll = useCallback(async () => {
		window.clearTimeout(timer.current);
		let next: StatusState;
		try {
			next = { kind: "ok", status: await getStatus() };
		} catch {
			next = { kind: "offline" };
		}
		if (!alive.current) return;
		setState(next);
		if (document.visibilityState === "visible") {
			timer.current = window.setTimeout(() => void poll(), active(next) ? BUSY_POLL_MS : IDLE_POLL_MS);
		}
	}, []);

	useEffect(() => {
		alive.current = true;
		const onVisible = () => {
			if (document.visibilityState === "visible") void poll();
			else window.clearTimeout(timer.current);
		};
		void poll();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			alive.current = false;
			window.clearTimeout(timer.current);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [poll]);

	const refresh = useCallback(() => void poll(), [poll]);
	return { state, refresh };
}
