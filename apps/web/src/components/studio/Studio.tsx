"use client";

import type { StartOptions } from "@design-studio/editor-engine";
import { AnimatePresence } from "motion/react";
import { memo, type ReactNode, useEffect } from "react";
import { AgentSettingsDialog } from "../agent/AgentSettingsDialog";
import { StudioEngineProvider, StudioUiProvider, useAgentSnapshot, useStudio, useStudioUi } from "../engine/StudioEngine";
import { Onboarding } from "../onboarding/Onboarding";
import { isOnboardingDone } from "../onboarding/persistence";
import { AgentPanel } from "./AgentPanel";
import { LayersPanel } from "./LayersPanel";
import { Overlays } from "./Overlays";
import { PropertiesPanel } from "./PropertiesPanel";
import { TopBar } from "./TopBar";
import { Workspace } from "./Workspace";

/**
 * The studio shell. React renders the static layout once; the editor engine (packages/editor-engine) then
 * owns everything inside it imperatively, so this markup must never re-render with different content.
 * Memoised with no props: context updates only re-render the React islands inside it (the status badge).
 */
const StudioShell = memo(function StudioShell() {
	return (
		<div className="studio">
			<TopBar />
			<LayersPanel />
			<Workspace />
			<PropertiesPanel />
			<AgentPanel />
			<Overlays />
		</div>
	);
});

interface StudioProps {
	/** The engine's start options: the project to edit (loaded from and saved to the local server) and its ref. Stable identity. */
	options: StartOptions;
	onStartError?(err: unknown): void;
	/** Extra layers above the studio (command palette), inside the engine and UI providers. */
	children?: ReactNode;
}

export function Studio({ options, onStartError, children }: StudioProps) {
	return (
		<StudioEngineProvider options={options} onStartError={onStartError}>
			<StudioUiProvider>
				<StudioShell />
				<StudioLayers />
				{children}
			</StudioUiProvider>
		</StudioEngineProvider>
	);
}

/** React overlays above the studio: first-run onboarding and agent settings. */
function StudioLayers() {
	const studio = useStudio();
	const snapshot = useAgentSnapshot();
	const ui = useStudioUi();
	const { openOnboarding, openSettings } = ui;

	useEffect(() => {
		if (!studio) return;
		if (!isOnboardingDone()) openOnboarding();
		const offOnboarding = studio.onOpenOnboarding(openOnboarding);
		const offSettings = studio.onOpenAgentSettings(openSettings);
		return () => {
			offOnboarding();
			offSettings();
		};
	}, [studio, openOnboarding, openSettings]);

	if (!studio) return null;
	return (
		<>
			<AnimatePresence>
				{ui.onboardingOpen && (
					<Onboarding
						key="onboarding"
						studio={studio}
						onClose={(handoff) => {
							ui.closeOnboarding();
							// The agent is working on the new design: put the user in its composer.
							if (handoff) requestAnimationFrame(() => document.getElementById("agentInput")?.focus({ preventScroll: true }));
						}}
					/>
				)}
			</AnimatePresence>
			<AnimatePresence>
				{ui.settingsOpen && !ui.onboardingOpen && snapshot && (
					<AgentSettingsDialog
						key="agent-settings"
						studio={studio}
						snapshot={snapshot}
						onClose={ui.closeSettings}
						onRunSetup={ui.openOnboarding}
					/>
				)}
			</AnimatePresence>
		</>
	);
}
