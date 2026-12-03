/**
 * Website projects as real code (server side): a Next.js App Router + Tailwind CSS + TypeScript project in its
 * workspace folder. Used by the server's `/api` code-project routes and by the agent's code tools.
 *
 * `dir` is always the absolute project folder from the workspace store. Paths are POSIX-style, relative to it, and
 * contained in it (see `resolveProjectPath`).
 */
import type { DevServer, FileContent, FileList, PageList, WebsiteTemplate, WriteFile } from "@design-studio/workspace";
import { createDevRunner } from "./dev.ts";
import { deleteProjectFile, listFiles, readTextFile, writeTextFile } from "./files.ts";
import { listPages } from "./pages.ts";
import { scaffold } from "./scaffold.ts";

export { LOG_LINES, lastErrorLine } from "./dev.ts";
export { CodePathError, CodeProjectError, ConflictError } from "./errors.ts";
export { MAX_LISTED_FILES } from "./files.ts";
export { packageName, TEMPLATES_DIR } from "./scaffold.ts";

export interface CodeProjects {
	/** Create the project's files from a template into an existing, empty project folder. */
	scaffold(dir: string, template: WebsiteTemplate, name: string): Promise<void>;
	listFiles(dir: string): Promise<FileList>;
	/** Text only, size-limited. */
	readFile(dir: string, path: string): Promise<FileContent>;
	/** Creates folders; `ConflictError` on a stale base. */
	writeFile(dir: string, write: WriteFile): Promise<FileContent>;
	deleteFile(dir: string, path: string): Promise<void>;
	listPages(dir: string): Promise<PageList>;
	dev: {
		status(dir: string): DevServer;
		/** Resolves once running or failed; installs deps if node_modules is missing or package.json changed. */
		start(dir: string): Promise<DevServer>;
		stop(dir: string): Promise<DevServer>;
		/** Resolves with the running URL, starting the server if needed; throws with the failure otherwise. */
		ensure(dir: string): Promise<string>;
		stopAll(): Promise<void>;
		/** Subscribe to state/log changes of one project (for future live updates). */
		subscribe(dir: string, listener: (s: DevServer) => void): () => void;
	};
}

export interface CodeProjectsOptions {
	/** Inclusive range for dev-server ports. Default 4500–4599. */
	portRange?: [number, number];
	/** Default: `bun install`. */
	installCommand?: string[];
	/** Default: `bun x next dev -p <port> -H 127.0.0.1`. The server must listen on 127.0.0.1:<port>. */
	devCommand?: (port: number) => string[];
}

export function createCodeProjects(options: CodeProjectsOptions = {}): CodeProjects {
	// The server runs on Bun, so its own executable runs the projects' tooling too.
	const bun = process.execPath;
	return {
		scaffold,
		listFiles,
		readFile: readTextFile,
		writeFile: writeTextFile,
		deleteFile: deleteProjectFile,
		listPages,
		dev: createDevRunner({
			portRange: options.portRange ?? [4500, 4599],
			installCommand: options.installCommand ?? [bun, "install"],
			devCommand: options.devCommand ?? ((port) => [bun, "x", "next", "dev", "-p", String(port), "-H", "127.0.0.1"]),
		}),
	};
}
