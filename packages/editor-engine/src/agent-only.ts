/* Agent-only startup (StartOptions.mode "agent-only"): the agent panel, its connection, the brand kit and the
   studio settings, for projects with their own editor (websites). No canvas, panels, menus, keymap or autosave. */
import type { StartOptions } from "./api";
import { S } from "./engine/core";
import { loadStartupState } from "./io/browser-storage";
import { restoreSettings, startSettingsSession } from "./project/session";

export async function startAgentOnly({ projectRef, promptContext, agentUrl }: StartOptions) {
	const saved = await loadStartupState();
	restoreSettings(saved.settings);
	startSettingsSession();
	S.initAgentPanel({ projectRef, promptContext, agentUrl });
	window.addEventListener("beforeunload", () => S.saveNow());
}
