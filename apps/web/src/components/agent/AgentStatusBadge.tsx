"use client";

import { useAgentSnapshot, useStudio, useStudioUi } from "../engine/StudioEngine";
import { shortModelName } from "./agentModel";
import "./agent.css";

type BadgeState = "online" | "busy" | "connecting" | "offline" | "incompatible" | "idle";

/** Top bar badge: connection dot, agent name and short model name. Opens agent settings. */
export function AgentStatusBadge() {
	const studio = useStudio();
	const snapshot = useAgentSnapshot();
	const { openSettings } = useStudioUi();

	let state: BadgeState = "connecting";
	let name = "Agent";
	let detail = "Starting…";
	if (snapshot) {
		if (snapshot.connection === "online") {
			if (snapshot.agent) {
				state = snapshot.busy ? "busy" : "online";
				name = snapshot.agent.name;
				detail = shortModelName(snapshot);
			} else {
				state = "idle";
				name = "No agent";
				detail = "Choose one";
			}
		} else {
			state = snapshot.connection;
			detail = { connecting: "Connecting…", offline: "Offline", incompatible: "Needs restart" }[snapshot.connection];
		}
	}
	const stateText = {
		online: "online",
		busy: "working",
		connecting: "connecting",
		offline: "offline: the agent server isn't running",
		incompatible: "the agent server needs a restart",
		idle: "no agent chosen",
	}[state];

	return (
		<button
			type="button"
			className="vm-badge"
			data-state={state}
			id="agentStatusBadge"
			disabled={!studio}
			onClick={openSettings}
			title="Agent settings"
			aria-label={`Agent settings. ${name}${detail && state !== "offline" && state !== "incompatible" && state !== "connecting" ? `, ${detail}` : ""}, ${stateText}`}
		>
			<span className="vm-badge-dot" aria-hidden="true" />
			<span className="vm-badge-name">{name}</span>
			{detail && (
				<span className="vm-badge-model" aria-hidden="true">
					{detail}
				</span>
			)}
		</button>
	);
}
