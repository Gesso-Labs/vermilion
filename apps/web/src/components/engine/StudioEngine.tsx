"use client";

import type { AgentSnapshot, BrandKit, StudioApi } from "@design-studio/editor-engine";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";

const StudioContext = createContext<StudioApi | null>(null);

/**
 * Loads and starts the editor engine in the browser, then provides its API to the React layers
 * (onboarding, agent settings, status badge). `null` until the engine has started.
 */
export function StudioEngineProvider({ children }: { children: ReactNode }) {
	const [studio, setStudio] = useState<StudioApi | null>(null);

	useEffect(() => {
		let cancelled = false;
		// Dynamic import on purpose: the engine touches `document`/`window` at module load, so it must
		// stay out of the server render and only load in the browser.
		import("@design-studio/editor-engine")
			.then(async (engine) => {
				await engine.startStudio();
				if (!cancelled) setStudio(engine.studio);
			})
			.catch((err: unknown) => console.error("Vermilion failed to start", err));
		return () => {
			cancelled = true;
		};
	}, []);

	return <StudioContext.Provider value={studio}>{children}</StudioContext.Provider>;
}

export const useStudio = () => useContext(StudioContext);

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
