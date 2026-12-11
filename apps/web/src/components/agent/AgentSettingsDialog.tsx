"use client";

import type { AgentSnapshot, StudioApi } from "@design-studio/editor-engine";
import { motion, useIsPresent } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "../ui/icons";
import { focusOnMount, useModal } from "../ui/modal";
import { PublishSettings } from "../website/PublishSettings";
import { PreviewBrowser } from "../workspace/PreviewBrowser";
import { useServerStatus } from "../workspace/useServerStatus";
import { AgentPicker } from "./AgentPicker";
import { defaultAgentId, shortModelName } from "./agentModel";
import { McpSetup } from "./McpSetup";
import { EffortControl, ModelPicker } from "./ModelControls";
import "./agent.css";

interface Props {
	studio: StudioApi;
	snapshot: AgentSnapshot;
	onClose(): void;
	/** "Run setup again" (canvas editor); omitted where onboarding doesn't apply (website projects). */
	onRunSetup?(): void;
}

/** Agent settings: choose the agent (keys, install help), model and effort. Render inside <AnimatePresence>. */
export function AgentSettingsDialog({ studio, snapshot, onClose, onRunSetup }: Props) {
	const ref = useRef<HTMLDivElement>(null);
	const present = useIsPresent();
	useModal(ref, present);
	const titleId = useId();
	const agentsId = useId();
	const modelId = useId();
	const effortId = useId();
	const mcpId = useId();
	const publishId = useId();
	const [selectedId, setSelectedId] = useState<string | null>(() => defaultAgentId(snapshot));

	// Agents arrive after connecting; follow the running agent when it changes (e.g. after "Switch to").
	const runningId = snapshot.agent?.id ?? null;
	const firstId = defaultAgentId(snapshot);
	useEffect(() => {
		if (runningId) setSelectedId(runningId);
	}, [runningId]);
	useEffect(() => {
		setSelectedId((id) => id ?? firstId);
	}, [firstId]);

	const subtitle =
		snapshot.connection !== "online"
			? {
					connecting: "Connecting to the agent server…",
					offline: "The agent server is offline",
					incompatible: "The agent server needs a restart",
				}[snapshot.connection]
			: snapshot.agent
				? [snapshot.harness || snapshot.agent.name, shortModelName(snapshot)].filter(Boolean).join(" · ")
				: "No agent is running yet";

	return (
		<motion.div
			className="vm-dialog-layer"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			exit={{ opacity: 0 }}
			transition={{ duration: 0.18 }}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === "Escape") {
					e.preventDefault();
					onClose();
				}
			}}
		>
			<button type="button" className="vm-dialog-scrim" aria-label="Close agent settings" tabIndex={-1} onClick={onClose} />
			<motion.div
				ref={ref}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="vm-dialog"
				data-testid="agent-settings"
				initial={{ opacity: 0, y: 8 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: 4 }}
				transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
			>
				<header className="vm-dialog-head">
					<div>
						<h2 id={titleId} className="vm-dialog-title" tabIndex={-1} ref={focusOnMount}>
							Agent settings
						</h2>
						<p className="vm-dialog-sub" data-connection={snapshot.connection}>
							<span className="vm-badge-dot" aria-hidden="true" />
							{subtitle}
						</p>
					</div>
					<button type="button" className="vm-icon-btn" onClick={onClose} aria-label="Close">
						<CloseIcon size={16} />
					</button>
				</header>
				<div className="vm-dialog-body">
					<section className="vm-section">
						<h3 id={agentsId} className="vm-section-title">
							Agent
						</h3>
						<AgentPicker
							studio={studio}
							snapshot={snapshot}
							selectedId={selectedId}
							onSelect={setSelectedId}
							allowSwitch
							labelledBy={agentsId}
						/>
					</section>
					{snapshot.connection === "online" && snapshot.agent && (
						<>
							<section className="vm-section">
								<h3 id={modelId} className="vm-section-title">
									Model
								</h3>
								<ModelPicker studio={studio} snapshot={snapshot} labelledBy={modelId} />
							</section>
							<section className="vm-section">
								<h3 id={effortId} className="vm-section-title">
									Effort
								</h3>
								<EffortControl studio={studio} snapshot={snapshot} labelledBy={effortId} />
							</section>
						</>
					)}
					<section className="vm-section" aria-labelledby={mcpId}>
						<h3 id={mcpId} className="vm-section-title">
							Use Vermilion from your coding agent
						</h3>
						<McpSetup snapshot={snapshot} />
					</section>
					<section className="vm-section" aria-labelledby={publishId}>
						<h3 id={publishId} className="vm-section-title">
							Publishing
						</h3>
						<PublishSettings />
					</section>
					<PreviewBrowserSection />
				</div>
				<footer className="vm-dialog-foot">
					{onRunSetup ? (
						<button type="button" className="vm-link-btn" onClick={onRunSetup}>
							Run setup again
						</button>
					) : (
						<span />
					)}
					<button type="button" className="vm-btn is-primary" onClick={onClose}>
						Done
					</button>
				</footer>
			</motion.div>
		</motion.div>
	);
}

/** "Preview browser": whether the agent can take screenshots of the sites it builds, with "Install now" when it can't. */
function PreviewBrowserSection() {
	const titleId = useId();
	const { state, refresh } = useServerStatus();
	if (state.kind !== "ok") return null;
	return (
		<section className="vm-section" aria-labelledby={titleId} data-testid="settings-preview-browser">
			<h3 id={titleId} className="vm-section-title">
				Preview browser
			</h3>
			<PreviewBrowser renderer={state.status.renderer} onChange={refresh} variant="row" />
		</section>
	);
}
