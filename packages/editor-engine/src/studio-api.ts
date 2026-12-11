/* The engine's public API for the React shell (see api.ts): project, legacy autosave, stores, agent actions, brand kit, new artboard. */
import { ClientMessage, describeIssues } from "@design-studio/protocol";
import { z } from "zod";
import { agentStore } from "./agent/agent-store";
import type { ArtboardSpec, StudioApi } from "./api";
import { brandStore, parseBrandKit } from "./brand";
import { S } from "./engine/core";
import { clearAutosave, readAutosave } from "./io/browser-storage";
import { liveEvents } from "./live-events";
import { studioMode } from "./mode";
import { flushProject, projectState, renameProject } from "./project/session";
import { openAgentSettings, openOnboarding } from "./shell-events";

/** Largest artboard side accepted by `document.newArtboard`. */
const MAX_ARTBOARD_SIDE = 20000;

const SIDE_ERROR = `Artboard sides must be between 1 and ${MAX_ARTBOARD_SIDE} px.`;
const Side = z
	.number({ error: SIDE_ERROR })
	.transform(Math.round)
	.pipe(z.number().min(1, { error: SIDE_ERROR }).max(MAX_ARTBOARD_SIDE, { error: SIDE_ERROR }));
const ArtboardSpecSchema = z.object({
	width: Side,
	height: Side,
	name: z.string({ error: "The artboard name must be text." }).trim(),
	background: z.string({ error: "The artboard background must be a CSS value." }).optional(),
}) satisfies z.ZodType<ArtboardSpec, unknown>;

/** Validates an outgoing message (callers pass user input such as API keys) and sends it; false when offline. */
function sendChecked(msg: ClientMessage): boolean {
	const parsed = ClientMessage.safeParse(msg);
	if (!parsed.success) throw new Error(describeIssues(parsed.error));
	return S.sendToAgent(parsed.data);
}

function newArtboard(input: ArtboardSpec) {
	if (studioMode() === "agent-only") {
		throw new Error("studio.document.newArtboard needs the canvas editor: this page runs only the agent panel (website project).");
	}
	const parsed = ArtboardSpecSchema.safeParse(input);
	if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? SIDE_ERROR);
	const { width, height, name, background } = parsed.data;
	// Built through the DOM so the name and background can't inject markup.
	const ab = document.createElement("div");
	ab.id = "artboard";
	ab.dataset.name = name || "Untitled";
	ab.style.width = S.px(width);
	ab.style.height = S.px(height);
	if (background) ab.style.background = background;
	if (!ab.style.background) ab.style.backgroundColor = "#ffffff";
	S.replaceDocument(ab.outerHTML);
}

export const studio: StudioApi = {
	project: {
		getSnapshot: projectState.getSnapshot,
		subscribe: projectState.subscribe,
		rename: renameProject,
		flush: flushProject,
	},
	legacy: { readAutosave, clearAutosave },
	agent: {
		getSnapshot: agentStore.getSnapshot,
		subscribe: agentStore.subscribe,
		setAgent(id) {
			if (sendChecked({ type: "set_agent", id })) agentStore.dispatch({ type: "pending", pending: "agent" });
		},
		setApiKey(provider, key) {
			if (sendChecked({ type: "set_api_key", provider, key })) agentStore.dispatch({ type: "pending", pending: "api_key" });
		},
		setModel(provider, id) {
			sendChecked({ type: "set_model", provider, id });
		},
		setThinking(level) {
			sendChecked({ type: "set_thinking", level });
		},
		setUseLibrary(on) {
			sendChecked({ type: "set_use_library", on });
		},
		refresh() {
			sendChecked({ type: "refresh_agents" });
		},
		prompt(text, images = []) {
			S.promptAgent(text, images);
		},
		open() {
			S.toggleAgentPanel(true);
		},
		onToolEvent: liveEvents.onToolEvent,
	},
	onProjectEvent: liveEvents.onProjectEvent,
	brand: {
		getSnapshot: brandStore.getSnapshot,
		subscribe: brandStore.subscribe,
		set(kit) {
			let next = null;
			if (kit) {
				const parsed = parseBrandKit(kit);
				if (!parsed.ok) throw new Error(parsed.error);
				next = parsed.kit;
			}
			brandStore.replace(next);
			S.settings.brand = brandStore.getSnapshot();
			S.saveSettings();
		},
	},
	document: { newArtboard },
	fonts: Object.freeze(S.FONTS.map((f) => f.name)),
	onOpenOnboarding: openOnboarding.on,
	onOpenAgentSettings: openAgentSettings.on,
};
