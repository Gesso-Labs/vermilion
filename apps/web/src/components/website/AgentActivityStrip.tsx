"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { AgentActivity } from "./useAgentActivity";

const EASE = [0.2, 0, 0, 1] as const;

interface AgentActivityStripProps {
	activity: AgentActivity;
	/** False while the agent panel is open: it shows the same live step itself. */
	show: boolean;
	onOpenFile(path: string): void;
}

/**
 * Above the main area while the agent runs and its panel is collapsed: its current step ("Editing app/page.tsx") and
 * how many it took so far. A step on a file opens that file in the Code view.
 */
export function AgentActivityStrip({ activity, show, onOpenFile }: AgentActivityStripProps) {
	const { stepPath } = activity;
	const reduce = useReducedMotion();
	const step = activity.step ?? "Thinking…";
	return (
		<AnimatePresence initial={false}>
			{activity.busy && show && (
				<motion.div
					key="activity"
					className="site-activity"
					role="status"
					aria-live="polite"
					data-testid="agent-activity"
					initial={{ height: 0, opacity: 0 }}
					animate={{ height: 32, opacity: 1 }}
					exit={{ height: 0, opacity: 0 }}
					transition={{ duration: 0.16, ease: EASE }}
				>
					<span className="site-activity-dot" aria-hidden="true" />
					<span className="site-activity-label">{activity.client ?? "Agent"}</span>
					<span className="site-activity-step">
						<AnimatePresence mode="popLayout" initial={false}>
							<motion.span
								key={step}
								className="site-activity-text vm-ellipsis"
								initial={{ opacity: 0, y: reduce ? 0 : 6 }}
								animate={{ opacity: 1, y: 0 }}
								exit={{ opacity: 0, y: reduce ? 0 : -6 }}
								transition={{ duration: 0.16, ease: EASE }}
							>
								{stepPath ? (
									<button
										type="button"
										className="site-activity-link"
										title={`Show ${stepPath} in the code`}
										onClick={() => onOpenFile(stepPath)}
									>
										{step}
									</button>
								) : (
									step
								)}
							</motion.span>
						</AnimatePresence>
					</span>
					{activity.count > 0 && <span className="site-activity-count">Step {activity.count}</span>}
				</motion.div>
			)}
		</AnimatePresence>
	);
}

/** In the preview after the agent changed files: "2 files changed · View code" (gone a few seconds after the last change). */
export function ChangedFilesChip({ paths, onView }: { paths: readonly string[]; onView(path: string): void }) {
	const reduce = useReducedMotion();
	const latest = paths.at(-1);
	return (
		<AnimatePresence>
			{latest && (
				<motion.div
					key="changes"
					className="site-changes"
					role="status"
					data-testid="changed-files"
					initial={{ opacity: 0, y: reduce ? 0 : 6 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.16, ease: EASE }}
				>
					<span className="site-changes-text" title={paths.join("\n")}>
						{paths.length === 1 ? latest.split("/").at(-1) : `${paths.length} files`} changed
					</span>
					<button type="button" className="site-changes-link" onClick={() => onView(latest)}>
						View code
					</button>
				</motion.div>
			)}
		</AnimatePresence>
	);
}

/** "2:14" (or "1:02:03") for a duration in whole seconds. */
export function clock(seconds: number): string {
	const s = Math.max(0, Math.floor(seconds));
	const hours = Math.floor(s / 3600);
	const mm = String(Math.floor((s % 3600) / 60));
	const ss = String(s % 60).padStart(2, "0");
	return hours ? `${hours}:${mm.padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
}

/** Seconds since `since`, ticking every second; 0 while null. */
function useSecondsSince(since: number | null): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (since === null) return;
		setNow(Date.now());
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [since]);
	return since === null ? 0 : (now - since) / 1000;
}

/**
 * Top bar, while an agent works in this project: a spinner, what it does now ("Editing app/page.tsx") and the run's
 * clock. Clicking it shows the agent panel. Separate from the preview's pill, so neither reads as the other.
 */
export function AgentRunChip({ activity, onOpen }: { activity: AgentActivity; onOpen(): void }) {
	const reduce = useReducedMotion();
	const elapsed = useSecondsSince(activity.startedAt);
	const who = activity.client ?? "Agent";
	const step = activity.step ?? "Thinking…";
	return (
		<AnimatePresence initial={false}>
			{activity.busy && (
				<motion.button
					key="run"
					type="button"
					className="site-run"
					data-testid="agent-run"
					title={`${who} is working: ${step} Show the agent`}
					onClick={onOpen}
					initial={{ opacity: 0, y: reduce ? 0 : -4 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.16, ease: EASE }}
				>
					<span className="site-run-spinner" aria-hidden="true" />
					<span className="site-run-who">{who}</span>
					<span className="site-run-step vm-ellipsis">{step}</span>
					<span className="site-run-time" data-testid="agent-run-time">
						{clock(elapsed)}
					</span>
				</motion.button>
			)}
		</AnimatePresence>
	);
}
