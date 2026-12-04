/**
 * Code projects (websites and web apps) as real code, server side: a Next.js App Router + Tailwind CSS + TypeScript
 * project in its workspace folder. Used by the server's `/api` code-project routes and by the agent's code tools.
 *
 * `dir` is always the absolute project folder from the workspace store. Paths are POSIX-style, relative to it, and
 * contained in it (see `resolveProjectPath`).
 */
import type { DevServer, FileContent, FileList, PageList, ScreenFlow, WriteFile } from "@design-studio/workspace";
import { createDevRunner, type DevChange } from "./dev.ts";
import { deleteProjectFile, listFiles, readTextFile, writeTextFile } from "./files.ts";
import { listFlow } from "./flow.ts";
import { listPages } from "./pages.ts";
import { type CodeTemplate, scaffold } from "./scaffold.ts";
import { type ChangeAuthor, createWriteLog, type FilesChange, type PagesChange, watchFiles } from "./watch.ts";

export { type CompileStatus, createCompileTracker, parseLocation } from "./compile.ts";
export { type DevChange, LOG_LINES, lastErrorLine, MAX_LOG_EVENT_LINES } from "./dev.ts";
export { CodePathError, CodeProjectError, ConflictError } from "./errors.ts";
export { MAX_LISTED_FILES } from "./files.ts";
export { CodeTemplate, packageName, TEMPLATES_DIR } from "./scaffold.ts";
export type { ChangeAuthor, FilesChange, PagesChange } from "./watch.ts";

/** A live change of an open project: its files, its routes, its dev server, its compiler, its output. */
export type ProjectChange = FilesChange | PagesChange | DevChange;

export interface ProjectWatcher {
	/** The dev server's and the compiler's state now, as changes (what a newly opened editor needs first). */
	current(): ProjectChange[];
	/** Resolves once the project's files and routes are known: changes from then on are reported against them. */
	ready: Promise<void>;
	close(): void;
}

/** Who writes through `writeFile`/`deleteFile`: their changes are reported as made by them, not "external". */
export type WriteAuthor = Exclude<ChangeAuthor, "external">;

export interface CodeProjects {
	/** Create the project's files from a template into an existing, empty project folder. */
	scaffold(dir: string, template: CodeTemplate, name: string): Promise<void>;
	listFiles(dir: string): Promise<FileList>;
	/** Text only, size-limited. */
	readFile(dir: string, path: string): Promise<FileContent>;
	/** Creates folders; `ConflictError` on a stale base. */
	writeFile(dir: string, write: WriteFile, by?: WriteAuthor): Promise<FileContent>;
	deleteFile(dir: string, path: string, by?: WriteAuthor): Promise<void>;
	listPages(dir: string): Promise<PageList>;
	/** Screens (pages) and the links between them, from the source. */
	listFlow(dir: string): Promise<ScreenFlow>;
	dev: {
		status(dir: string): DevServer;
		/** Resolves once running or failed; installs deps if node_modules is missing or package.json changed. */
		start(dir: string): Promise<DevServer>;
		stop(dir: string): Promise<DevServer>;
		/** Resolves with the running URL, starting the server if needed; throws with the failure otherwise. */
		ensure(dir: string): Promise<string>;
		stopAll(): Promise<void>;
		/** Subscribe to state/log changes of one project. */
		subscribe(dir: string, listener: (s: DevServer) => void): () => void;
	};
}

/** Live updates of open projects, for the server (the agent's tools only need `CodeProjects`). */
export interface ProjectWatching {
	/**
	 * Watches the project's files (batched, attributed to who wrote them), routes, dev server and compiler until
	 * closed. `onError`: the watcher stopped on its own (the folder went away).
	 */
	watch(dir: string, listener: (change: ProjectChange) => void, onError?: (err: Error) => void): ProjectWatcher;
}

export interface CodeProjectsOptions {
	/** Inclusive range for dev-server ports. Default 4500–4599. */
	portRange?: [number, number];
	/** Default: `bun install`. */
	installCommand?: string[];
	/** Default: `bun x next dev -p <port> -H 127.0.0.1`. The server must listen on 127.0.0.1:<port>. */
	devCommand?: (port: number) => string[];
	/** How long the file watcher gathers changes before reporting them. Default 150 ms. */
	batchMs?: number;
}

export function createCodeProjects(options: CodeProjectsOptions = {}): CodeProjects & ProjectWatching {
	// The server runs on Bun, so its own executable runs the projects' tooling too.
	const bun = process.execPath;
	const writes = createWriteLog();
	const dev = createDevRunner({
		portRange: options.portRange ?? [4500, 4599],
		installCommand: options.installCommand ?? [bun, "install"],
		devCommand: options.devCommand ?? ((port) => [bun, "x", "next", "dev", "-p", String(port), "-H", "127.0.0.1"]),
	});
	return {
		scaffold,
		listFiles,
		readFile: readTextFile,
		async writeFile(dir, write, by) {
			// Recorded before (the watcher may see the write at once) and after (the claim lasts from the write's end).
			if (by) writes.record(dir, write.path, by);
			const written = await writeTextFile(dir, write);
			if (by) writes.record(dir, written.path, by);
			return written;
		},
		async deleteFile(dir, file, by) {
			if (by) writes.record(dir, file, by);
			await deleteProjectFile(dir, file);
			if (by) writes.record(dir, file, by);
		},
		listPages,
		listFlow,
		watch(dir, listener, onError) {
			const files = watchFiles(dir, {
				writes,
				onChange: listener,
				onSource: () => dev.sourceChanged(dir),
				...(onError ? { onError } : {}),
				...(options.batchMs === undefined ? {} : { batchMs: options.batchMs }),
			});
			const offDev = dev.events(dir, listener);
			return {
				ready: files.ready,
				current() {
					const { state, url, error } = dev.status(dir);
					return [
						{ kind: "dev", state, url, error },
						{ kind: "compile", ...dev.compile(dir) },
					];
				},
				close() {
					files.close();
					offDev();
				},
			};
		},
		dev,
	};
}
