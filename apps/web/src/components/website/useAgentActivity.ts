"use client";

import type { StudioApi } from "@design-studio/editor-engine";
import { useEffect, useState } from "react";
import { describeTool, type FileWork, toolFile } from "./live";

export interface AgentActivity {
	/** The agent (or an outside agent) is working. */
	busy: boolean;
	/** The outside agent doing the work ("Claude Code"), or null for the built-in agent. */
	client: string | null;
	/** The latest step in words ("Editing app/page.tsx"), kept until the next one starts; null before the first. */
	step: string | null;
	/** The file the latest step works on, if any. */
	stepPath: string | null;
	/** Tool calls started in this run. */
	count: number;
	/** Files an agent tool is working on right now. */
	files: ReadonlyMap<string, FileWork>;
	/** When the run began (ms since the epoch; when this page saw it begin, for a run already under way); null while idle. */
	startedAt: number | null;
}

const IDLE: AgentActivity = { busy: false, client: null, step: null, stepPath: null, count: 0, files: new Map(), startedAt: null };

/** A file the agent works on stays marked at least this long, so a quick read or edit is still seen. */
const MIN_FILE_MS = 1400;
/**
 * An outside agent reports its calls but not when its turn ends: it counts as working until this long after its
 * latest call ended, so the strip doesn't flicker between calls.
 */
const OUTSIDE_LINGER_MS = 4000;

interface RunningTool {
	file: { path: string; work: FileWork } | null;
	startedAt: number;
}

/** What the agent is doing, from its tool calls as they start and end. */
export function useAgentActivity(studio: StudioApi | null): AgentActivity {
	const [activity, setActivity] = useState<AgentActivity>(IDLE);

	useEffect(() => {
		if (!studio) return;
		/** Running calls, plus finished file calls still within their minimum time. */
		const running = new Map<string, RunningTool>();
		const timers = new Set<number>();
		let busy = studio.agent.getSnapshot().busy;
		/** An outside agent is working (a call running, or one ended within OUTSIDE_LINGER_MS). */
		let outsideBusy = false;
		let outsideTimer = 0;
		/** Outside calls started and not ended yet. */
		const outsideOpen = new Set<string>();
		let client: string | null = null;
		let count = 0;
		let step: string | null = null;
		let startedAt: number | null = busy ? Date.now() : null;
		let stepPath: string | null = null;

		const publish = () => {
			const files = new Map<string, FileWork>();
			for (const { file } of running.values()) if (file) files.set(file.path, file.work);
			const working = busy || outsideBusy;
			setActivity({ busy: working, client: busy ? null : client, step, stepPath, count, files, startedAt: working ? startedAt : null });
		};
		const clear = () => {
			running.clear();
			for (const timer of timers) window.clearTimeout(timer);
			timers.clear();
		};
		const reset = () => {
			startedAt = Date.now();
			count = 0;
			step = null;
			stepPath = null;
		};

		const offAgent = studio.agent.subscribe(() => {
			const now = studio.agent.getSnapshot().busy;
			if (now === busy) return;
			busy = now;
			if (busy) {
				if (!outsideBusy) reset();
			} else if (!outsideBusy) {
				clear();
			}
			publish();
		});
		const offTools = studio.agent.onToolEvent((event) => {
			const outside = event.client !== undefined;
			if (event.phase === "start") {
				if (outside) {
					if (!busy && !outsideBusy) reset();
					outsideBusy = true;
					client = event.client ?? null;
					window.clearTimeout(outsideTimer);
					outsideOpen.add(event.id);
				}
				count++;
				const file = toolFile(event.name, event.args);
				step = describeTool(event);
				stepPath = file && file.work !== "deleting" ? file.path : null;
				running.set(event.id, { file, startedAt: Date.now() });
				publish();
				return;
			}
			const call = running.get(event.id);
			if (outside && outsideOpen.delete(event.id) && !outsideOpen.size) {
				window.clearTimeout(outsideTimer);
				outsideTimer = window.setTimeout(() => {
					outsideBusy = false;
					if (!busy) clear();
					publish();
				}, OUTSIDE_LINGER_MS);
			}
			if (!call) return;
			const left = call.file ? MIN_FILE_MS - (Date.now() - call.startedAt) : 0;
			if (left <= 0) {
				running.delete(event.id);
				publish();
				return;
			}
			const timer = window.setTimeout(() => {
				timers.delete(timer);
				if (running.delete(event.id)) publish();
			}, left);
			timers.add(timer);
		});
		publish();
		return () => {
			offAgent();
			offTools();
			window.clearTimeout(outsideTimer);
			clear();
		};
	}, [studio]);

	return activity;
}
