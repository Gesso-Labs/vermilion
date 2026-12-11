/**
 * The editor engine's public API for the React shell (onboarding, settings, status badge).
 *
 * The engine owns the WebSocket to the agent server and the document; React reads snapshots through
 * `subscribe`/`getSnapshot` (works with `useSyncExternalStore`) and calls the actions below.
 * Snapshots are immutable: a new object every time something changes, the same object otherwise.
 */
import type { ProjectFile } from "@design-studio/document";
import type { AgentInfo, ImageData, ModelInfo, ProjectEvent } from "@design-studio/protocol";

export interface AgentToolEvent {
	phase: "start" | "end";
	/** Tool call id: pairs a start with its end. */
	id: string;
	/** e.g. "code_edit_file", "site_screenshot". */
	name: string;
	/** The call's arguments (as sent by the server; long strings shortened). */
	args: unknown;
	/** Set on "end". */
	isError?: boolean;
	/** Set when an outside agent (connected over MCP) made the call: its display name, e.g. "Claude Code". */
	client?: string;
}

/** An outside agent's MCP session working in the open project. */
export interface OutsideAgent {
	/** The MCP session (opaque); one agent can have several. */
	session: string;
	/** Display name, e.g. "Claude Code". */
	client: string;
}

export type AgentConnection =
	/** Connecting (or reconnecting) to the agent server. */
	| "connecting"
	| "online"
	/** The agent server isn't running or can't be reached. */
	| "offline"
	/** The agent server speaks another protocol version; the studio stopped reconnecting. */
	| "incompatible";

export interface AgentSnapshot {
	connection: AgentConnection;
	/** The running agent, or null when none is selected/available yet. */
	agent: { id: string; name: string } | null;
	agents: AgentInfo[];
	/** e.g. "omp 19.1.1". Empty when no agent runs. */
	harness: string;
	models: ModelInfo[];
	model: { provider: string; id: string } | null;
	thinking: string;
	thinkingLevels: string[];
	/** The agent uses the skill library on its own; off: only when a prompt asks for a library skill. Saved on the server. */
	useLibrary: boolean;
	/** The agent is working on a run. */
	busy: boolean;
	/** Set while a set_agent / set_api_key request is in flight (cleared by the next state message or error). */
	pending: "agent" | "api_key" | null;
	/** The latest error the server reported, cleared by the next successful state change. */
	error: string | null;
	/** Outside agents (Claude Code, Cursor, … over MCP) connected to the open project, in connection order. */
	outsideAgents: OutsideAgent[];
}

export interface BrandKit {
	name: string;
	/** Hex colors, most important first (2–6). */
	colors: string[];
	/** Font family names from `StudioApi.fonts`. */
	headingFont: string | null;
	bodyFont: string | null;
	logo: { dataUrl: string; name: string } | null;
}

export interface ArtboardSpec {
	width: number;
	height: number;
	name: string;
	/** Any CSS background value. */
	background?: string;
}

/**
 * Where the editor loads and saves its document. The workspace shell passes one per opened project
 * (backed by the local server); without one the engine keeps today's browser autosave (IndexedDB).
 */
export interface ProjectBackend {
	/** Project name shown in the top bar. */
	name: string;
	/** The document to edit (the editor opens its first artboard). */
	load(): Promise<ProjectFile>;
	/** Called after edits, debounced by the engine. Rejecting shows "Couldn't save" and retries on the next edit. */
	save(document: ProjectFile): Promise<void>;
	/** A PNG of the artboard (longest side ≤ 640px), sent a few seconds after edits settle. */
	saveThumbnail(png: Blob): Promise<void>;
	/** Renames the project (from the top bar). Resolves with the stored name. */
	rename(name: string): Promise<string>;
}

export interface StartOptions {
	/** Canvas projects: load/save the document. Ignored in "agent-only" mode. */
	project?: ProjectBackend;
	/**
	 * "canvas" (default): the full editor. "agent-only": only the agent panel and its connection (website and
	 * app projects, which have their own React editor); design_* tool calls answer with an error telling the
	 * agent to use the code tools.
	 */
	mode?: "canvas" | "agent-only";
	/** The open project, sent to the agent server (`set_project`) on every connect, so code tools know where to work. */
	projectRef?: { workspaceId: string; projectId: string; type: "canvas" | "website" | "app" };
	/**
	 * Agent-only mode: extra context appended to every prompt (e.g. the website's current page and viewport),
	 * read at send time.
	 */
	promptContext?: () => string;
	/**
	 * The agent server's WebSocket URL when the shell talks to a non-default local server (development
	 * `?serverUrl=` override). Only ws://localhost or ws://127.0.0.1 is accepted; `?agentUrl=` still wins.
	 */
	agentUrl?: string;
}

export type SaveState = "saved" | "saving" | "unsaved" | "failed";

export interface ProjectSnapshot {
	/** The open project's name, or null in browser-autosave mode. */
	name: string | null;
	saveState: SaveState;
	/** The latest save error, cleared by the next successful save. */
	error: string | null;
}

export interface Store<T> {
	getSnapshot(): T;
	subscribe(listener: () => void): () => void;
}

export interface StudioApi {
	/** The open project: name and save state. Present in both modes (name null with browser autosave). */
	project: Store<ProjectSnapshot> & {
		rename(name: string): Promise<void>;
		/** Saves now (skipping the debounce), e.g. before navigating away. */
		flush(): Promise<void>;
	};
	/** The design autosaved in this browser by earlier versions, for one-time import into a workspace. */
	legacy: {
		/** The autosaved design as a project file, or null when there is none. Doesn't need the editor to be started. */
		readAutosave(): Promise<ProjectFile | null>;
		/** Forgets the browser autosave after it was imported. */
		clearAutosave(): Promise<void>;
	};
	agent: Store<AgentSnapshot> & {
		setAgent(id: string): void;
		/** Saves the key on the agent server's machine (null removes it). */
		setApiKey(provider: "anthropic", key: string | null): void;
		setModel(provider: string, id: string): void;
		setThinking(level: string): void;
		/** Lets the agent use the skill library on its own, or only when asked (saved on the server for every tab and project). */
		setUseLibrary(on: boolean): void;
		refresh(): void;
		/** Sends a prompt as if typed in the agent panel (adds the studio and brand context, opens the panel). */
		prompt(text: string, images?: ImageData[]): void;
		/** Shows the agent panel. */
		open(): void;
		/** Every tool call of the running agent as it starts and ends (for live UI: "Editing hero.tsx…"). */
		onToolEvent(listener: (event: AgentToolEvent) => void): () => void;
	};
	/** Live events for the open project from the server (files, pages, dev server, compiler, log). */
	onProjectEvent(listener: (event: ProjectEvent["event"]) => void): () => void;
	/** The current brand kit (persisted with the studio settings); null when the user has none. */
	brand: Store<BrandKit | null> & { set(kit: BrandKit | null): void };
	document: {
		/** Starts a fresh design with an empty artboard of this size (undoable). */
		newArtboard(spec: ArtboardSpec): void;
	};
	/** Fonts the studio can load (Google Fonts families). */
	fonts: readonly string[];
	/** "Help › Run setup again" asks the shell to show onboarding. */
	onOpenOnboarding(listener: () => void): () => void;
	/** The agent panel's settings button (and "no agent yet" state) asks the shell to show agent settings. */
	onOpenAgentSettings(listener: () => void): () => void;
}
