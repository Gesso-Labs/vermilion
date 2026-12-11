"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EFFORTS, effortOf, shortModelName } from "../agent/agentModel";
import { EffortControl, ModelPicker } from "../agent/ModelControls";
import { useAgentSnapshot, useStudio } from "../engine/StudioEngine";
import { ChevronDownIcon, PlugIcon, SparklesIcon } from "../ui/icons";
import "./agent-panel.css";

interface AgentPanelProps {
	/** Which edge of the screen the panel is docked to; its hairline faces the main area. */
	side?: "left" | "right";
	/** What the agent will look at with the next prompt (e.g. "/pricing · Desktop"), shown as a chip in the composer. */
	context?: string;
	/** Offer the library toggle (website and app projects; canvas projects don't use the library). */
	library?: boolean;
}

/**
 * Agent chat panel. Connection, transcript, composer and tool execution live in @design-studio/editor-engine
 * (agent/agent-panel.ts), which fills the elements with ids below; the header's agent, model and effort menu is React.
 */
export function AgentPanel({ side = "right", context, library = false }: AgentPanelProps) {
	return (
		<aside className="panel ui" id="agentPanel" aria-label="Agent" data-side={side}>
			<div className="agent-head">
				<span className="conn-dot" id="agentConn" />
				<AgentModelMenu />
				<span className="agent-spacer" />
				<OutsideAgentsStatus />
				<button type="button" className="icon-btn" id="agentNew" title="New chat" aria-label="New chat" />
				<button type="button" className="icon-btn" id="agentSettings" title="Agent settings" aria-label="Agent settings" />
				<button type="button" className="icon-btn" id="agentClose" title="Hide the agent (Ctrl+L)" aria-label="Hide the agent" />
			</div>
			<div className="agent-warning" id="agentVision" hidden>
				This model can&apos;t see images, so it can&apos;t check its own renders. Pick a vision model for the best results.
			</div>
			<div className="agent-offline" id="agentOffline" role="status">
				<p id="agentOfflineText" />
			</div>
			<div className="agent-body">
				<div className="agent-log" id="agentLog" />
				<button type="button" className="agent-jump" id="agentJump" hidden>
					Jump to latest
				</button>
			</div>
			<div className="agent-composer" id="agentComposer">
				<div className="agent-steer" id="agentSteer" hidden>
					Will be sent to the running agent
				</div>
				<div className="agent-box">
					<div className="agent-attachments" id="agentAttachments" />
					<textarea id="agentInput" rows={1} aria-label="Message the agent" />
					<div className="agent-actions">
						<button
							type="button"
							className="icon-btn"
							id="agentAttach"
							title="Attach reference images (or paste or drop them)"
							aria-label="Attach reference images"
						/>
						<div className="agent-context" id="agentContext" />
						{library && <LibraryToggle />}
						{context && (
							<span className="agent-chip is-static" title="The agent sees what you're looking at">
								<span className="agent-chip-value">{context}</span>
							</span>
						)}
						<span className="agent-spacer" />
						<button type="button" className="agent-send" id="agentSend" />
					</div>
				</div>
			</div>
		</aside>
	);
}

/** "Library" on/off: whether the agent may use the motion and 3D skills library on its own. */
function LibraryToggle() {
	const studio = useStudio();
	const snapshot = useAgentSnapshot();
	const on = snapshot?.useLibrary ?? true;
	const ready = !!studio && snapshot?.connection === "online";
	return (
		<button
			type="button"
			className="agent-chip agent-library"
			aria-pressed={on}
			disabled={!ready}
			title={
				on
					? "Let the agent use motion & 3D skills from the library on its own. Off: only when you ask or click Add to site."
					: "Off: the agent uses library skills only when you ask or click Add to site. Click to let it use them on its own."
			}
			onClick={() => studio?.agent.setUseLibrary(!on)}
		>
			<SparklesIcon size={12} />
			<span className="agent-chip-label">Library</span>
		</button>
	);
}

/** "Claude Code connected": outside agents (over MCP) connected to this project, a quiet note in the header. */
function OutsideAgentsStatus() {
	const snapshot = useAgentSnapshot();
	const names = [...new Set(snapshot?.outsideAgents.map((a) => a.client))];
	if (!names.length) return null;
	const label = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.length} outside agents`;
	return (
		<span
			className="agent-outside"
			role="status"
			data-testid="outside-agent-status"
			title={`${names.join(", ")} ${names.length === 1 ? "is" : "are"} connected to this project and can work in it`}
		>
			<PlugIcon size={13} />
			<span className="agent-outside-label">{label} connected</span>
		</span>
	);
}

/** "omp · Haiku 4.5": the running agent and model; opens a popover with the model list and the effort control. */
function AgentModelMenu() {
	const studio = useStudio();
	const snapshot = useAgentSnapshot();
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const popoverId = useId();
	const modelLabel = useId();
	const effortLabel = useId();
	const ready = !!studio && !!snapshot && snapshot.connection === "online" && !!snapshot.agent;

	useEffect(() => {
		if (!open) return;
		const onPointer = (e: PointerEvent) => {
			if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape") return;
			e.stopPropagation();
			setOpen(false);
			buttonRef.current?.focus();
		};
		document.addEventListener("pointerdown", onPointer, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("pointerdown", onPointer, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [open]);

	// Nothing to choose without a running agent.
	useEffect(() => {
		if (!ready) setOpen(false);
	}, [ready]);

	const name = snapshot?.agent?.name ?? "Agent";
	const model = ready && snapshot ? shortModelName(snapshot) : "";
	const effort = ready && snapshot ? effortOf(snapshot.thinkingLevels, snapshot.thinking) : null;
	const effortName = EFFORTS.find((e) => e.id === effort)?.label;
	const title = ready ? `Model and effort${effortName ? ` (${effortName})` : ""}` : "No agent is running";

	return (
		<div className="agent-model" ref={rootRef}>
			<button
				ref={buttonRef}
				type="button"
				className="agent-model-btn"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-controls={open ? popoverId : undefined}
				disabled={!ready}
				title={title}
				onClick={() => setOpen((v) => !v)}
			>
				<span className="agent-model-agent">{name}</span>
				{model && (
					<>
						<span className="agent-model-sep" aria-hidden="true">
							·
						</span>
						<span className="agent-model-name">{model}</span>
					</>
				)}
				{ready && <ChevronDownIcon size={12} className="agent-model-chevron" />}
			</button>
			{open && studio && snapshot && (
				<div className="agent-popover" id={popoverId} role="dialog" aria-label="Model and effort">
					<div className="agent-popover-label" id={modelLabel}>
						Model
					</div>
					<ModelPicker studio={studio} snapshot={snapshot} labelledBy={modelLabel} />
					<div className="agent-popover-label" id={effortLabel}>
						Effort
					</div>
					<EffortControl studio={studio} snapshot={snapshot} labelledBy={effortLabel} />
				</div>
			)}
		</div>
	);
}
