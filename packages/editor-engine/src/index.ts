/* Design Studio editor engine entry point.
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
import { startApp } from "./editor/commands";

declare global {
	interface Window {
		/** Set once the editor has started on this page (see startStudio). */
		__designStudioStarted?: boolean;
		/** The engine namespace, exposed in development for debugging in devtools. */
		S?: typeof S;
	}
}

/**
 * Boots the editor against the DOM rendered by <Studio />.
 * The engine attaches window/document listeners and builds menus once per page. When dev hot reload
 * re-evaluates these modules, a second start would duplicate all of that, so reload the page instead.
 */
export function startStudio() {
	if (window.__designStudioStarted) {
		window.location.reload();
		return;
	}
	window.__designStudioStarted = true;
	startApp().catch((err) => console.error("Design Studio failed to start", err));
	if (process.env.NODE_ENV !== "production") window.S = S; // handy for debugging in devtools
}
