/* Vermilion editor engine entry point.
   Modules attach their APIs to the shared `S` namespace when evaluated, so import order matters:
   engine → editor panels → file I/O → agent → commands (which wires everything together). */
import { S } from "./engine/core";
import "./engine/model";
import "./engine/styles";
import "./engine/serialize";
import "./editor/canvas";
import "./editor/layers-panel";
import "./editor/properties-panel";
import "./editor/code-panel";
import "./io/files";
import "./agent/agent-tools";
import "./agent/agent-panel";

import { startAgentOnly } from "./agent-only";
import type { StartOptions } from "./api";
import { startApp } from "./editor/commands";
import { setStudioMode } from "./mode";
import { studio } from "./studio-api";

/** The live project events' shapes (StudioApi.onProjectEvent gets `ProjectEvent["event"]`). */
export type { ProjectEvent } from "@design-studio/protocol";
export type {
	AgentConnection,
	AgentSnapshot,
	AgentToolEvent,
	ArtboardSpec,
	BrandKit,
	OutsideAgent,
	ProjectBackend,
	ProjectSnapshot,
	SaveState,
	StartOptions,
	Store,
	StudioApi,
} from "./api";
export { studio };

declare global {
	interface Window {
		/** Set once the editor has started on this page (see startStudio). */
		__designStudioStarted?: boolean;
		/** The engine namespace, exposed in development for debugging in devtools. */
		S?: typeof S;
		/** The public StudioApi, exposed in development for debugging in devtools. */
		studio?: typeof studio;
	}
}

/**
 * Boots the editor against the DOM rendered by <Studio /> (or, in "agent-only" mode, by <AgentPanel /> alone).
 * Resolves once the saved settings (brand kit included) and, in canvas mode, the document (from
 * `options.project`, or the browser autosave without one) are loaded and the UI is built; rejects if
 * startup fails (e.g. the project couldn't be loaded).
 * The engine attaches window/document listeners and builds menus once per page. When dev hot reload
 * re-evaluates these modules, a second start would duplicate all of that, so it reloads the page instead
 * (the returned promise then never settles).
 */
export function startStudio(options: StartOptions = {}): Promise<void> {
	if (window.__designStudioStarted) {
		window.location.reload();
		return new Promise(() => {});
	}
	window.__designStudioStarted = true;
	if (process.env.NODE_ENV !== "production") {
		// Handy for debugging in devtools.
		window.S = S;
		window.studio = studio;
	}
	const mode = options.mode ?? "canvas";
	setStudioMode(mode);
	return (mode === "agent-only" ? startAgentOnly(options) : startApp(options)).catch((err: unknown) => {
		console.error("Vermilion failed to start", err);
		throw err;
	});
}
