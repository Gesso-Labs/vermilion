import type { StudioApi } from "@design-studio/editor-engine";

/** Leaves the editor for another page after saving pending edits (a failed save is already shown in the top bar). */
export function leaveEditor(studio: StudioApi | null, href: string) {
	const go = () => window.location.assign(href);
	if (studio) studio.project.flush().then(go, go);
	else go();
}
