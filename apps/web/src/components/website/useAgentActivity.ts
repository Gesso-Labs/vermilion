"use client";

import type { StudioApi } from "@design-studio/editor-engine";
import { useEffect, useState } from "react";
import { describeTool, type FileWork, toolFile } from "./live";

export interface AgentActivity {
	/** The agent is running. */
	busy: boolean;
	/** The latest step in words ("Editing app/page.tsx"), kept until the next one starts; null before the first. */
	step: string | null;
	/** The file the latest step works on, if any. */
	stepPath: string | null;
	/** Tool calls started in this run. */
	count: number;
	/** Files an agent tool is working on right now. */
	files: ReadonlyMap<string, FileWork>;
}

const IDLE: AgentActivity = { busy: false, step: null, stepPath: null, count: 0, files: new Map() };

/** A file the agent works on stays marked at least this long, so a quick read or edit is still seen. */
const MIN_FILE_MS = 1400;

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
		let count = 0;
		let step: string | null = null;
		let stepPath: string | null = null;

		const publish = () => {
			const files = new Map<string, FileWork>();
			for (const { file } of running.values()) if (file) files.set(file.path, file.work);
			setActivity({ busy, step, stepPath, count, files });
		};
		const clear = () => {
			running.clear();
			for (const timer of timers) window.clearTimeout(timer);
			timers.clear();
		};

		const offAgent = studio.agent.subscribe(() => {
			const now = studio.agent.getSnapshot().busy;
			if (now === busy) return;
			busy = now;
			if (busy) {
				count = 0;
				step = null;
				stepPath = null;
			} else {
				clear();
			}
			publish();
		});
		const offTools = studio.agent.onToolEvent((event) => {
			if (event.phase === "start") {
				count++;
				const file = toolFile(event.name, event.args);
				step = describeTool(event);
				stepPath = file && file.work !== "deleting" ? file.path : null;
				running.set(event.id, { file, startedAt: Date.now() });
				publish();
				return;
			}
			const call = running.get(event.id);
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
			clear();
		};
	}, [studio]);

	return activity;
}
