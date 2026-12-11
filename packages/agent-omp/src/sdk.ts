/**
 * Loads the omp (oh-my-pi) SDK and describes the part of its surface this adapter uses.
 * The SDK is resolved at runtime (global install or package), so these are minimal local views.
 */
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface OmpModel {
	provider: string;
	id: string;
	name?: string;
	input?: string[];
}

export interface ContentBlock {
	type: string;
	text?: string;
	thinking?: string;
	data?: string;
	mimeType?: string;
	id?: string;
	name?: string;
	arguments?: unknown;
	intent?: string;
}

export interface OmpMessage {
	role: string;
	content?: string | ContentBlock[];
	stopReason?: string;
	errorMessage?: string;
	toolCallId?: string;
	isError?: boolean;
	usage?: { input?: number; output?: number; cacheRead?: number; cost?: { total?: number } };
}

export interface SessionEvent {
	type: string;
	messages?: OmpMessage[];
	message?: OmpMessage;
	/** A streaming update; `partial` is the assistant message so far (tool calls carry their partly parsed arguments). */
	assistantMessageEvent?: { type: string; delta?: string; contentIndex?: number; partial?: { content?: ContentBlock[] } };
	toolCallId?: string;
	toolName?: string;
	args?: unknown;
	intent?: string;
	result?: { content?: ContentBlock[] };
	isError?: boolean;
}

export interface OmpSession {
	readonly model?: OmpModel;
	readonly thinkingLevel?: string;
	readonly messages: OmpMessage[];
	readonly isStreaming: boolean;
	/** The session file of a file-backed session (it changes on newSession). */
	readonly sessionFile?: string;
	subscribe(listener: (event: SessionEvent) => void): () => void;
	prompt(text: string, options: Record<string, unknown>): Promise<boolean>;
	abort(): Promise<void>;
	newSession(): Promise<boolean>;
	setModelTemporary(model: OmpModel): Promise<void>;
	setThinkingLevel(level: string): void;
	getAvailableThinkingLevels(): readonly string[];
	dispose(): Promise<void>;
}

export interface OmpModelRegistry {
	refresh(): Promise<void>;
	getAvailable(): OmpModel[];
	find(provider: string, id: string): OmpModel | undefined;
}

/** A tool as omp's `customTools` option expects it. `parameters` is a JSON Schema document. */
export interface OmpCustomTool {
	name: string;
	label: string;
	description: string;
	parameters: Record<string, unknown>;
	loadMode: "essential";
	approval: "read";
	execute(
		toolCallId: string,
		params: unknown,
		onUpdate: unknown,
		ctx: unknown,
		signal?: AbortSignal,
	): Promise<{ content: ContentBlock[]; details?: unknown }>;
}

export interface OmpSdk {
	VERSION?: string;
	imageGenTool?: { name: string };
	discoverAuthStorage(): Promise<unknown>;
	ModelRegistry: new (authStorage: unknown) => OmpModelRegistry;
	SessionManager: {
		inMemory(): unknown;
		/** Opens (or, when missing, starts) a session file; `sessionDir` is where newSession puts the next one. */
		open(
			filePath: string,
			sessionDir?: string,
			storage?: undefined,
			options?: { initialCwd?: string; suppressBreadcrumb?: boolean },
		): Promise<unknown>;
	};
	createAgentSession(options: Record<string, unknown>): Promise<{ session: OmpSession; modelFallbackMessage?: string }>;
}

let loading: Promise<{ sdk: OmpSdk; source: string }> | undefined;

/**
 * Dynamic imports on purpose: the SDK location is chosen at runtime. The globally installed omp wins,
 * so the agent runs on exactly the harness (and credentials) you already use. OMP_PACKAGES_DIR points at
 * another install; a project-local `bun add @oh-my-pi/pi-coding-agent` is the last resort.
 * The result is cached; a failed load is retried on the next call.
 */
export function loadOmp(): Promise<{ sdk: OmpSdk; source: string }> {
	loading ??= importOmp().catch((err: unknown) => {
		loading = undefined;
		throw err;
	});
	return loading;
}

async function importOmp(): Promise<{ sdk: OmpSdk; source: string }> {
	const root =
		process.env.OMP_PACKAGES_DIR ??
		path.join(process.env.BUN_INSTALL ?? path.join(homedir(), ".bun"), "install", "global", "node_modules", "@oh-my-pi");
	const entry = path.join(root, "pi-coding-agent", "src", "index.ts");
	if (await Bun.file(entry).exists()) {
		const sdk = (await import(pathToFileURL(entry).href)) as unknown as OmpSdk;
		return { sdk, source: root };
	}
	// A variable specifier keeps the type checker from requiring the optional local package.
	const sdkPackage = "@oh-my-pi/pi-coding-agent";
	try {
		const sdk = (await import(sdkPackage)) as unknown as OmpSdk;
		return { sdk, source: `${sdkPackage} package` };
	} catch {
		throw new Error(
			`omp isn't installed (looked in ${root}). Install it with \`bun install -g @oh-my-pi/pi-coding-agent\` or set OMP_PACKAGES_DIR to its @oh-my-pi folder.`,
		);
	}
}
