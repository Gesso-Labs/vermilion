"use client";

import { useEffect, useRef } from "react";
import { useAgentSnapshot, useStudio } from "../engine/StudioEngine";

/** Home's prompt box hands the first prompt of a new project to its editor through this tab's session storage. */
export const PENDING_PROMPT_KEY = "vermilion.pendingPrompt";

export interface PendingPromptData {
	projectId: string;
	prompt: string;
}

export function queuePrompt(data: PendingPromptData): void {
	try {
		window.sessionStorage.setItem(PENDING_PROMPT_KEY, JSON.stringify(data));
	} catch {
		// Storage blocked: the project still opens, without the queued prompt.
	}
}

function readPending(projectId: string): string | null {
	try {
		const raw = window.sessionStorage.getItem(PENDING_PROMPT_KEY);
		if (!raw) return null;
		const data: unknown = JSON.parse(raw);
		if (typeof data !== "object" || data === null || !("projectId" in data) || !("prompt" in data)) return null;
		return data.projectId === projectId && typeof data.prompt === "string" ? data.prompt : null;
	} catch {
		return null;
	}
}

/** Sends the prompt queued for this project once the agent is online and chosen, then forgets it. */
export function PendingPrompt({ projectId }: { projectId: string }) {
	const studio = useStudio();
	const agent = useAgentSnapshot();
	const sent = useRef(false);
	const ready = agent?.connection === "online" && agent.agent !== null;

	useEffect(() => {
		if (!studio || !ready || sent.current) return;
		const prompt = readPending(projectId);
		if (prompt === null) return;
		sent.current = true;
		window.sessionStorage.removeItem(PENDING_PROMPT_KEY);
		studio.agent.prompt(prompt);
	}, [studio, ready, projectId]);

	return null;
}
