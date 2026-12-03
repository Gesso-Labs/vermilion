"use client";

import type { AgentSnapshot, BrandKit, ProjectBackend, ProjectSnapshot, StartOptions, StudioApi } from "@design-studio/editor-engine";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";

const StudioContext = createContext<StudioApi | null>(null);
const ProjectBackendContext = createContext<ProjectBackend | null>(null);

/**
 * Loads and starts the editor engine in the browser, then provides its API to the React layers
 * (onboarding, agent settings, status badge). `null` until the engine has started.
 * `options` must keep its identity: the engine starts once per page load.
 */
export function StudioEngineProvider({
	options,
	onStartError,
	children,
}: {
	/** With `project`, the engine loads and saves that project instead of the browser autosave. */
	options: StartOptions;
	/** Startup failed (e.g. the project couldn't be loaded); without it the error is only logged. */
	onStartError?(err: unknown): void;
	children: ReactNode;
}) {
	const [studio, setStudio] = useState<StudioApi | null>(null);

	useEffect(() => {
		let cancelled = false;
		// Dynamic import on purpose: the engine touches `document`/`window` at module load, so it must
		// stay out of the server render and only load in the browser.
		import("@design-studio/editor-engine")
			.then(async (engine) => {
				await engine.startStudio(options);
				if (!cancelled) setStudio(engine.studio);
			})
			.catch((err: unknown) => {
				console.error("Vermilion failed to start", err);
				if (!cancelled) onStartError?.(err);
			});
		return () => {
			cancelled = true;
		};
	}, [options, onStartError]);

	return (
		<ProjectBackendContext.Provider value={options.project ?? null}>
			<StudioContext.Provider value={studio}>{children}</StudioContext.Provider>
		</ProjectBackendContext.Provider>
	);
}

export const useStudio = () => useContext(StudioContext);

/** The project the editor was started with (null in browser-autosave mode). Available before the engine starts. */
export const useProjectBackend = () => useContext(ProjectBackendContext);

const noSubscribe = () => () => {};
const getNull = () => null;

/** The live agent snapshot (connection, agents, models…), null before the engine starts. */
export function useAgentSnapshot(): AgentSnapshot | null {
	const studio = useStudio();
	const subscribe = useCallback((listener: () => void) => (studio ? studio.agent.subscribe(listener) : () => {}), [studio]);
	const get = useCallback(() => (studio ? studio.agent.getSnapshot() : null), [studio]);
	return useSyncExternalStore(studio ? subscribe : noSubscribe, studio ? get : getNull, getNull);
}

/** The saved brand kit, null when there is none (or before the engine starts). */
export function useBrandKit(): BrandKit | null {
	const studio = useStudio();
	const subscribe = useCallback((listener: () => void) => (studio ? studio.brand.subscribe(listener) : () => {}), [studio]);
	const get = useCallback(() => (studio ? studio.brand.getSnapshot() : null), [studio]);
	return useSyncExternalStore(studio ? subscribe : noSubscribe, studio ? get : getNull, getNull);
}

/** The open project's name and save state, null before the engine starts. */
export function useProjectSnapshot(): ProjectSnapshot | null {
	const studio = useStudio();
	const subscribe = useCallback((listener: () => void) => (studio ? studio.project.subscribe(listener) : () => {}), [studio]);
	const get = useCallback(() => (studio ? studio.project.getSnapshot() : null), [studio]);
	return useSyncExternalStore(studio ? subscribe : noSubscribe, studio ? get : getNull, getNull);
}

interface StudioUi {
	onboardingOpen: boolean;
	settingsOpen: boolean;
	openOnboarding(): void;
	closeOnboarding(): void;
	openSettings(): void;
	closeSettings(): void;
}

const StudioUiContext = createContext<StudioUi | null>(null);

/** Which React overlay is open (onboarding, agent settings), shared by the top bar badge and the layers. */
export function StudioUiProvider({ children }: { children: ReactNode }) {
	const [onboardingOpen, setOnboardingOpen] = useState(false);
	const [settingsOpen, setSettingsOpen] = useState(false);
	// Stable action identities, so effects that register them with the engine run once.
	const actions = useMemo(
		() => ({
			openOnboarding: () => {
				setSettingsOpen(false);
				setOnboardingOpen(true);
			},
			closeOnboarding: () => setOnboardingOpen(false),
			openSettings: () => setSettingsOpen(true),
			closeSettings: () => setSettingsOpen(false),
		}),
		[],
	);
	const value = useMemo<StudioUi>(() => ({ onboardingOpen, settingsOpen, ...actions }), [onboardingOpen, settingsOpen, actions]);
	return <StudioUiContext.Provider value={value}>{children}</StudioUiContext.Provider>;
}

export function useStudioUi(): StudioUi {
	const ui = useContext(StudioUiContext);
	if (!ui) throw new Error("useStudioUi must be used inside <StudioUiProvider>");
	return ui;
}
