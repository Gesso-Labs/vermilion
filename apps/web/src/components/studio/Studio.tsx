"use client";

import { useEffect } from "react";
import { AgentPanel } from "./AgentPanel";
import { LayersPanel } from "./LayersPanel";
import { Overlays } from "./Overlays";
import { PropertiesPanel } from "./PropertiesPanel";
import { TopBar } from "./TopBar";
import { Workspace } from "./Workspace";

/**
 * The studio shell. React renders the static layout once; the editor engine (src/lib/studio) then owns
 * everything inside it imperatively, so this component must never re-render with different markup.
 */
export function Studio() {
	useEffect(() => {
		// Dynamic import on purpose: the engine touches `document`/`window` at module load, so it must
		// stay out of the server render and only load in the browser.
		void import("@design-studio/editor-engine").then(({ startStudio }) => startStudio());
	}, []);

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
}
