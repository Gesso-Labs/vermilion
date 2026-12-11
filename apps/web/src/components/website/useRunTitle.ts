"use client";

import { useEffect, useState } from "react";

export type RunMark = "working" | "done" | null;

/** The tab title: "● Gelato Lab · Vermilion" while the agent works, "✓ Gelato Lab · Vermilion" after a run ended unseen. */
export function runTitle(name: string, mark: RunMark): string {
	const prefix = mark === "working" ? "● " : mark === "done" ? "✓ " : "";
	return `${prefix}${name} · Vermilion`;
}

/**
 * Keeps the tab title in step with the agent: marked while it works; when a run ends in a background tab, "done"
 * until the user comes back to it.
 */
export function useRunTitle(name: string, busy: boolean): void {
	const [done, setDone] = useState(false);
	const [wasBusy, setWasBusy] = useState(busy);
	if (wasBusy !== busy) {
		setWasBusy(busy);
		setDone(!busy && typeof document !== "undefined" && document.visibilityState === "hidden");
	}

	useEffect(() => {
		if (!done) return;
		const seen = () => {
			if (document.visibilityState === "visible") setDone(false);
		};
		document.addEventListener("visibilitychange", seen);
		window.addEventListener("focus", seen);
		return () => {
			document.removeEventListener("visibilitychange", seen);
			window.removeEventListener("focus", seen);
		};
	}, [done]);

	useEffect(() => {
		document.title = runTitle(name, busy ? "working" : done ? "done" : null);
	}, [name, busy, done]);
}
