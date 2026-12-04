/**
 * The folder store: workspaces and projects on disk.
 *
 *   <root>/.vermilion/state.json           registry: { currentWorkspace, workspaces: [{ id, name, path }] }
 *   <workspace>/.vermilion/workspace.json  { id, name, createdAt }
 *   <workspace>/<project-id>/project.json  manifest (a Project without its id and workspaceId, which the folders give)
 *   <workspace>/<project-id>/document.json ProjectFile (canvas projects; website and app projects hold their code)
 *   <workspace>/<project-id>/thumbnail.png
 *   <workspace>/.trash/<project-id>-<timestamp>/  deleted projects
 *
 * Ids are slugs and never change: renaming a workspace or a project only changes its name, so URLs stay valid. Every
 * file read is validated; a broken project folder is skipped with a warning instead of breaking the listing. All
 * operations run one at a time, so slug allocation and manifest updates never race.
 */
import type { Dirent } from "node:fs";
import { copyFile, cp, lstat, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { createProjectFile, type ProjectFile, ProjectFormatError, parseProjectFile, primaryArtboard } from "@design-studio/document";
import { z } from "zod";
import {
	type AppTemplate,
	type CreateProject,
	type CreateWorkspace,
	Id,
	isCodeProjectType,
	MAX_THUMBNAIL_BYTES,
	Project,
	type RecentList,
	type RenameWorkspace,
	type SaveDocument,
	type UpdateProject,
	type WebsiteTemplate,
	Workspace,
} from "../index.ts";
import {
	folderName,
	inside,
	isNotFound,
	isPng,
	readValid,
	slugify,
	uniqueName,
	WorkspaceError,
	writeFileAtomic,
	writeJsonAtomic,
} from "./files.ts";

const STATE_DIR = ".vermilion";
const REGISTRY_FILE = "state.json";
const WORKSPACE_FILE = "workspace.json";
const MANIFEST_FILE = "project.json";
const DOCUMENT_FILE = "document.json";
const THUMBNAIL_FILE = "thumbnail.png";
const TRASH_DIR = ".trash";
const DEFAULT_WORKSPACE = "My workspace";
const RECENT_LIMIT = 20;
const DEFAULT_SIZE = { width: 1080, height: 1080 };
const DEFAULT_BACKGROUND = "#ffffff";
const MAX_ID = 80;
const MAX_NAME = 120;

const RegistryEntry = z.object({
	id: Id,
	name: Workspace.shape.name,
	path: z.string().refine((p) => path.isAbsolute(p), "must be an absolute path"),
});
type RegistryEntry = z.infer<typeof RegistryEntry>;
const Registry = z.object({ currentWorkspace: Id, workspaces: z.array(RegistryEntry) });
type Registry = z.infer<typeof Registry>;
const WorkspaceFile = Workspace.pick({ id: true, name: true, createdAt: true });
const Manifest = Project.omit({ id: true, workspaceId: true });
type Manifest = z.infer<typeof Manifest>;

/** A registry entry whose folder is present, with its `workspace.json`. */
interface LiveWorkspace extends RegistryEntry {
	createdAt: string;
}

export interface WorkspaceStoreOptions {
	/** The folder holding the registry and, by default, the workspaces (`~/Vermilion`). */
	root: string;
	/** Where problems with files on disk are reported (each distinct message once). Default: console.warn. */
	warn?: (message: string) => void;
	/** The clock, for tests. */
	now?: () => Date;
	/** Fills a new, empty website or web app project folder from a template (`@design-studio/code-projects`). */
	scaffold?: (dir: string, template: WebsiteTemplate | AppTemplate, name: string) => Promise<void>;
}

/** What a duplicated code project leaves behind: dependencies, build output, Vermilion's dev-server state, the manifest. */
const NOT_DUPLICATED = new Set(["node_modules", ".next", ".vermilion", MANIFEST_FILE]);

export interface WorkspaceStore {
	/** Absolute path of the root folder. */
	readonly root: string;
	listWorkspaces(): Promise<Workspace[]>;
	createWorkspace(input: CreateWorkspace): Promise<Workspace>;
	renameWorkspace(workspaceId: string, input: RenameWorkspace): Promise<Workspace>;
	/** Makes it the current workspace. */
	openWorkspace(workspaceId: string): Promise<Workspace>;
	/** Last edited first. */
	listProjects(workspaceId: string): Promise<Project[]>;
	createProject(workspaceId: string, input: CreateProject): Promise<Project>;
	getProject(workspaceId: string, projectId: string): Promise<Project>;
	/** Changes the name only: the id, `updatedAt` and the document stay as they are. */
	renameProject(workspaceId: string, projectId: string, input: UpdateProject): Promise<Project>;
	/** Copies the document and thumbnail into a new project named "<name> copy". */
	duplicateProject(workspaceId: string, projectId: string): Promise<Project>;
	/** Moves the project folder to `<workspace>/.trash/`. */
	deleteProject(workspaceId: string, projectId: string): Promise<void>;
	/** The canvas document; counts as opening the project (Recent). */
	readDocument(workspaceId: string, projectId: string): Promise<ProjectFile>;
	/**
	 * Saves the document and advances `updatedAt` (strictly, even within one millisecond). A `baseUpdatedAt` other than
	 * the project's current `updatedAt` fails with `conflict`; null skips the check (overwrite). Counts as opening it.
	 */
	saveDocument(workspaceId: string, projectId: string, input: SaveDocument): Promise<Project>;
	readThumbnail(workspaceId: string, projectId: string): Promise<Uint8Array>;
	/** Stores a PNG (≤ MAX_THUMBNAIL_BYTES) and bumps `thumbnailVersion`; `updatedAt` stays. */
	writeThumbnail(workspaceId: string, projectId: string, png: Uint8Array): Promise<Project>;
	/** Opened projects across every workspace, most recently opened first, at most 20. */
	recent(): Promise<RecentList["recent"]>;
	/** The project's absolute folder and manifest (code projects work on the folder directly). */
	projectFolder(workspaceId: string, projectId: string): Promise<{ dir: string; project: Project }>;
	/**
	 * Records a change made in the folder (code projects) or an open: "edited" advances `updatedAt` (strictly) and
	 * `openedAt`, "opened" only `openedAt`.
	 */
	touchProject(workspaceId: string, projectId: string, change?: "edited" | "opened"): Promise<Project>;
}

const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The artboard's pixel size from its inline style, or null when it doesn't state one. */
function artboardSize(html: string): Project["size"] {
	const open = /^\s*<div\b[^>]*>/i.exec(html)?.[0] ?? "";
	const style = /\sstyle\s*=\s*"([^"]*)"/i.exec(open)?.[1] ?? "";
	const px = (prop: string) => Math.round(Number(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([\\d.]+)px`, "i").exec(style)?.[1]));
	const width = px("width");
	const height = px("height");
	return width > 0 && height > 0 ? { width, height } : null;
}

export function createWorkspaceStore(options: WorkspaceStoreOptions): WorkspaceStore {
	const root = path.resolve(options.root);
	const now = options.now ?? (() => new Date());
	const warnSink = options.warn ?? console.warn;
	const warned = new Set<string>();
	const warn = (message: string) => {
		if (warned.has(message)) return;
		warned.add(message);
		warnSink(message);
	};
	const registryFile = path.join(root, STATE_DIR, REGISTRY_FILE);

	let queue: Promise<unknown> = Promise.resolve();
	/** Runs `task` after every earlier operation has settled. */
	function serial<T>(task: () => Promise<T>): Promise<T> {
		const run = queue.then(task);
		queue = run.catch(() => {});
		return run;
	}

	// ── Workspaces ────────────────────────────────────────────────────────────

	async function saveRegistry(registry: Registry): Promise<void> {
		await mkdir(path.dirname(registryFile), { recursive: true });
		await writeJsonAtomic(registryFile, Registry.parse(registry));
	}

	async function readWorkspaceFile(entry: RegistryEntry): Promise<LiveWorkspace | null> {
		const file = path.join(entry.path, STATE_DIR, WORKSPACE_FILE);
		const read = await readValid(file, WorkspaceFile);
		if (read.status === "ok") return { ...entry, createdAt: read.data.createdAt };
		warn(
			read.status === "missing"
				? `Workspace "${entry.name}" is missing (${entry.path}); it is hidden until the folder is back.`
				: `Skipping workspace "${entry.name}": ${file} is unreadable (${read.reason}).`,
		);
		return null;
	}

	/** Creates the workspace folder (named after the workspace) in the root and returns its registry entry. */
	async function makeWorkspace(name: string, registry: Registry | null): Promise<RegistryEntry> {
		const id = uniqueName(slugify(name, "workspace"), new Set(registry?.workspaces.map((w) => w.id)), "-", MAX_ID);
		await mkdir(root, { recursive: true });
		const folders = new Set((await readdir(root)).map((n) => n.toLowerCase()));
		const folder = inside(root, uniqueName(folderName(name, "Workspace"), folders, " ", MAX_ID));
		await mkdir(path.join(folder, STATE_DIR), { recursive: true });
		await writeJsonAtomic(path.join(folder, STATE_DIR, WORKSPACE_FILE), WorkspaceFile.parse({ id, name, createdAt: now().toISOString() }));
		return { id, name, path: folder };
	}

	/** Workspace folders directly in the root, for rebuilding a lost or broken registry. */
	async function scanRoot(): Promise<RegistryEntry[]> {
		let dirents: Dirent[];
		try {
			dirents = await readdir(root, { withFileTypes: true });
		} catch (err) {
			if (isNotFound(err)) return [];
			throw err;
		}
		const found: RegistryEntry[] = [];
		for (const d of dirents) {
			if (!d.isDirectory() || d.name.startsWith(".")) continue;
			const folder = path.join(root, d.name);
			const read = await readValid(path.join(folder, STATE_DIR, WORKSPACE_FILE), WorkspaceFile);
			if (read.status !== "ok") continue;
			if (found.some((w) => w.id === read.data.id)) {
				warn(`Skipping workspace folder ${folder}: another workspace already uses the id "${read.data.id}".`);
				continue;
			}
			found.push({ id: read.data.id, name: read.data.name, path: folder });
		}
		return found;
	}

	async function loadRegistry(): Promise<Registry> {
		const read = await readValid(registryFile, Registry);
		if (read.status === "ok") return read.data;
		if (read.status === "invalid") warn(`${registryFile} is unreadable (${read.reason}); rebuilding it from the workspace folders.`);
		const found = await scanRoot();
		const workspaces = found.length ? found : [await makeWorkspace(DEFAULT_WORKSPACE, null)];
		const registry: Registry = { currentWorkspace: workspaces[0].id, workspaces };
		await saveRegistry(registry);
		return registry;
	}

	/**
	 * The registry and its workspaces whose folders are present. When none is (first run), creates "My workspace".
	 * `current` is the registry's current workspace, or the first present one.
	 */
	async function workspaces(): Promise<{ registry: Registry; live: LiveWorkspace[]; current: string }> {
		let registry = await loadRegistry();
		let live = (await Promise.all(registry.workspaces.map(readWorkspaceFile))).filter((w) => w !== null);
		if (!live.length) {
			const entry = await makeWorkspace(DEFAULT_WORKSPACE, registry);
			registry = { currentWorkspace: entry.id, workspaces: [...registry.workspaces, entry] };
			await saveRegistry(registry);
			const made = await readWorkspaceFile(entry);
			if (!made) throw new WorkspaceError("internal", `Could not create the workspace folder ${entry.path}.`);
			live = [made];
		}
		const current = live.find((w) => w.id === registry.currentWorkspace)?.id ?? live[0].id;
		return { registry, live, current };
	}

	const toWorkspace = (w: LiveWorkspace, current: string): Workspace => ({
		id: w.id,
		name: w.name,
		path: w.path,
		createdAt: w.createdAt,
		current: w.id === current,
	});

	function checkId(id: string, what: string): string {
		if (!Id.safeParse(id).success) throw new WorkspaceError("invalid", `"${id}" isn't a valid ${what} id.`);
		return id;
	}

	async function findWorkspace(workspaceId: string) {
		checkId(workspaceId, "workspace");
		const all = await workspaces();
		const workspace = all.live.find((w) => w.id === workspaceId);
		if (!workspace) throw new WorkspaceError("not_found", `There is no workspace "${workspaceId}".`);
		return { ...all, workspace };
	}

	async function renameWorkspaceNow(workspaceId: string, input: RenameWorkspace): Promise<Workspace> {
		const { registry, workspace, current } = await findWorkspace(workspaceId);
		const name = Workspace.shape.name.parse(input.name);
		await writeJsonAtomic(
			path.join(workspace.path, STATE_DIR, WORKSPACE_FILE),
			WorkspaceFile.parse({ id: workspace.id, name, createdAt: workspace.createdAt }),
		);
		await saveRegistry({ ...registry, workspaces: registry.workspaces.map((w) => (w.id === workspaceId ? { ...w, name } : w)) });
		return toWorkspace({ ...workspace, name }, current);
	}

	// ── Projects ──────────────────────────────────────────────────────────────

	/** The project's folder: a real directory (not a link) inside its workspace. */
	async function projectDir(workspace: LiveWorkspace, projectId: string): Promise<string> {
		const dir = inside(workspace.path, checkId(projectId, "project"));
		const stats = await lstat(dir).catch((err: unknown) => {
			if (isNotFound(err)) return null;
			throw err;
		});
		if (!stats?.isDirectory()) throw new WorkspaceError("not_found", `There is no project "${projectId}" in "${workspace.name}".`);
		return dir;
	}

	const toProject = (workspace: LiveWorkspace, id: string, manifest: Manifest): Project => ({ id, workspaceId: workspace.id, ...manifest });

	async function readProject(workspace: LiveWorkspace, projectId: string): Promise<{ dir: string; project: Project }> {
		const dir = await projectDir(workspace, projectId);
		const file = path.join(dir, MANIFEST_FILE);
		const read = await readValid(file, Manifest);
		if (read.status === "missing") throw new WorkspaceError("not_found", `There is no project "${projectId}" in "${workspace.name}".`);
		if (read.status === "invalid") throw new WorkspaceError("internal", `The project file ${file} is unreadable (${read.reason}).`);
		return { dir, project: toProject(workspace, projectId, read.data) };
	}

	async function writeManifest(dir: string, project: Project): Promise<Project> {
		const { id: _id, workspaceId: _workspaceId, ...manifest } = project;
		await writeJsonAtomic(path.join(dir, MANIFEST_FILE), Manifest.parse(manifest));
		return project;
	}

	async function projectsIn(workspace: LiveWorkspace): Promise<Project[]> {
		const dirents = await readdir(workspace.path, { withFileTypes: true });
		const projects: Project[] = [];
		for (const d of dirents) {
			if (!d.isDirectory() || d.name.startsWith(".")) continue;
			const file = path.join(workspace.path, d.name, MANIFEST_FILE);
			if (!Id.safeParse(d.name).success) continue;
			const read = await readValid(file, Manifest);
			if (read.status === "ok") projects.push(toProject(workspace, d.name, read.data));
			else if (read.status === "invalid")
				warn(`Skipping project folder ${path.dirname(file)}: ${MANIFEST_FILE} is unreadable (${read.reason}).`);
		}
		return projects.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.name.localeCompare(b.name));
	}

	/**
	 * Builds a project in a hidden temp folder, then renames it to a fresh slug from `name`, so a half-created project
	 * never shows up.
	 */
	async function addProject(
		workspace: LiveWorkspace,
		name: string,
		fill: (dir: string) => Promise<Omit<Manifest, "name" | "createdAt" | "updatedAt" | "openedAt">>,
	): Promise<Project> {
		const temp = inside(workspace.path, `.new-${crypto.randomUUID()}`);
		await mkdir(temp);
		try {
			const time = now().toISOString();
			const manifest = Manifest.parse({ name, createdAt: time, updatedAt: time, openedAt: null, ...(await fill(temp)) });
			await writeJsonAtomic(path.join(temp, MANIFEST_FILE), manifest);
			const taken = new Set((await readdir(workspace.path)).map((n) => n.toLowerCase()));
			const id = uniqueName(slugify(name, "project"), taken, "-", MAX_ID);
			await rename(temp, inside(workspace.path, id));
			return toProject(workspace, id, manifest);
		} catch (err) {
			await rm(temp, { recursive: true, force: true }).catch(() => {});
			throw err;
		}
	}

	async function createProjectNow(workspaceId: string, input: CreateProject): Promise<Project> {
		const { workspace } = await findWorkspace(workspaceId);
		if (input.type === "website" || input.type === "app") {
			const { scaffold } = options;
			if (!scaffold) throw new WorkspaceError("internal", "This server can't create website or web app projects.");
			const { type, template } = input;
			return addProject(workspace, input.name, async (dir) => {
				await scaffold(dir, template, input.name);
				return { type, size: null, thumbnailVersion: 0 };
			});
		}
		return addProject(workspace, input.name, async (dir) => {
			let document = input.document;
			if (!document) {
				const { width, height } = input.size ?? DEFAULT_SIZE;
				const background = escapeAttr(input.background ?? DEFAULT_BACKGROUND);
				const html = `<div id="artboard" data-name="${escapeAttr(input.name)}" style="width: ${width}px; height: ${height}px; background-color: ${background};"></div>`;
				document = { ...createProjectFile(html, now()), name: input.name };
			}
			await writeJsonAtomic(path.join(dir, DOCUMENT_FILE), document);
			return { type: input.type, size: artboardSize(primaryArtboard(document).html) ?? input.size ?? null, thumbnailVersion: 0 };
		});
	}

	async function duplicateProjectNow(workspaceId: string, projectId: string): Promise<Project> {
		const { workspace } = await findWorkspace(workspaceId);
		const { dir: source, project } = await readProject(workspace, projectId);
		const suffix = " copy";
		const name = `${project.name.slice(0, MAX_NAME - suffix.length).trimEnd()}${suffix}`;
		return addProject(workspace, name, async (dir) => {
			if (isCodeProjectType(project.type)) {
				// The project's code, without what `bun install` and the dev server recreate.
				await cp(source, dir, {
					recursive: true,
					verbatimSymlinks: true,
					filter: (from) => path.dirname(from) !== source || !NOT_DUPLICATED.has(path.basename(from).toLowerCase()),
				});
				const thumbnail = await lstat(path.join(dir, THUMBNAIL_FILE)).then(
					() => true,
					() => false,
				);
				return { type: project.type, size: project.size, thumbnailVersion: thumbnail ? 1 : 0 };
			}
			const copied = async (file: string) => {
				try {
					await copyFile(path.join(source, file), path.join(dir, file));
					return true;
				} catch (err) {
					if (isNotFound(err)) return false;
					throw err;
				}
			};
			await copied(DOCUMENT_FILE);
			const thumbnail = await copied(THUMBNAIL_FILE);
			return { type: project.type, size: project.size, thumbnailVersion: thumbnail ? 1 : 0 };
		});
	}

	async function deleteProjectNow(workspaceId: string, projectId: string): Promise<void> {
		const { workspace } = await findWorkspace(workspaceId);
		const dir = await projectDir(workspace, projectId);
		const trash = inside(workspace.path, TRASH_DIR);
		await mkdir(trash, { recursive: true });
		const stamp = now().toISOString().replace(/[-:.]/g, "");
		const taken = new Set((await readdir(trash)).map((n) => n.toLowerCase()));
		await rename(dir, inside(trash, uniqueName(`${projectId}-${stamp}`, taken, "-", 200)));
	}

	async function readDocumentNow(workspaceId: string, projectId: string): Promise<ProjectFile> {
		const { workspace } = await findWorkspace(workspaceId);
		const { dir, project } = await readProject(workspace, projectId);
		const file = path.join(dir, DOCUMENT_FILE);
		let text: string;
		try {
			text = await readFile(file, "utf8");
		} catch (err) {
			if (isNotFound(err)) throw new WorkspaceError("not_found", `"${project.name}" has no document.`);
			throw err;
		}
		let document: ProjectFile;
		try {
			document = parseProjectFile(JSON.parse(text));
		} catch (err) {
			const reason = err instanceof ProjectFormatError ? err.message : "not valid JSON";
			throw new WorkspaceError("internal", `The document ${file} is unreadable (${reason}).`);
		}
		await writeManifest(dir, { ...project, openedAt: now().toISOString() });
		return document;
	}

	async function saveDocumentNow(workspaceId: string, projectId: string, input: SaveDocument): Promise<Project> {
		const { workspace } = await findWorkspace(workspaceId);
		const { dir, project } = await readProject(workspace, projectId);
		if (project.type !== "canvas") throw new WorkspaceError("invalid", `"${project.name}" isn't a canvas project.`);
		const previous = Date.parse(project.updatedAt);
		if (input.baseUpdatedAt !== null && Date.parse(input.baseUpdatedAt) !== previous) {
			throw new WorkspaceError("conflict", `"${project.name}" was changed elsewhere since it was loaded.`);
		}
		await writeJsonAtomic(path.join(dir, DOCUMENT_FILE), input.document);
		// Strictly later than the last save, so a client holding the old value always gets a conflict.
		const updatedAt = new Date(Math.max(now().getTime(), previous + 1)).toISOString();
		const size = artboardSize(primaryArtboard(input.document).html) ?? project.size;
		return writeManifest(dir, { ...project, size, updatedAt, openedAt: updatedAt });
	}

	async function writeThumbnailNow(workspaceId: string, projectId: string, png: Uint8Array): Promise<Project> {
		if (png.length > MAX_THUMBNAIL_BYTES) throw new WorkspaceError("too_large", `Thumbnails are limited to ${MAX_THUMBNAIL_BYTES} bytes.`);
		if (!isPng(png)) throw new WorkspaceError("invalid", "The thumbnail must be a PNG image.");
		const { workspace } = await findWorkspace(workspaceId);
		const { dir, project } = await readProject(workspace, projectId);
		await writeFileAtomic(path.join(dir, THUMBNAIL_FILE), png);
		return writeManifest(dir, { ...project, thumbnailVersion: project.thumbnailVersion + 1 });
	}

	return {
		root,
		listWorkspaces: () =>
			serial(async () => {
				const { live, current } = await workspaces();
				return live.map((w) => toWorkspace(w, current));
			}),
		createWorkspace: (input) =>
			serial(async () => {
				const { registry, current } = await workspaces();
				const entry = await makeWorkspace(Workspace.shape.name.parse(input.name), registry);
				await saveRegistry({ ...registry, workspaces: [...registry.workspaces, entry] });
				const live = await readWorkspaceFile(entry);
				if (!live) throw new WorkspaceError("internal", `Could not create the workspace folder ${entry.path}.`);
				return toWorkspace(live, current);
			}),
		renameWorkspace: (workspaceId, input) => serial(() => renameWorkspaceNow(workspaceId, input)),
		openWorkspace: (workspaceId) =>
			serial(async () => {
				const { registry, workspace } = await findWorkspace(workspaceId);
				await saveRegistry({ ...registry, currentWorkspace: workspace.id });
				return toWorkspace(workspace, workspace.id);
			}),
		listProjects: (workspaceId) => serial(async () => projectsIn((await findWorkspace(workspaceId)).workspace)),
		createProject: (workspaceId, input) => serial(() => createProjectNow(workspaceId, input)),
		getProject: (workspaceId, projectId) =>
			serial(async () => (await readProject((await findWorkspace(workspaceId)).workspace, projectId)).project),
		renameProject: (workspaceId, projectId, input) =>
			serial(async () => {
				const { dir, project } = await readProject((await findWorkspace(workspaceId)).workspace, projectId);
				return writeManifest(dir, { ...project, name: Project.shape.name.parse(input.name) });
			}),
		duplicateProject: (workspaceId, projectId) => serial(() => duplicateProjectNow(workspaceId, projectId)),
		deleteProject: (workspaceId, projectId) => serial(() => deleteProjectNow(workspaceId, projectId)),
		readDocument: (workspaceId, projectId) => serial(() => readDocumentNow(workspaceId, projectId)),
		saveDocument: (workspaceId, projectId, input) => serial(() => saveDocumentNow(workspaceId, projectId, input)),
		readThumbnail: (workspaceId, projectId) =>
			serial(async () => {
				const { dir, project } = await readProject((await findWorkspace(workspaceId)).workspace, projectId);
				try {
					return new Uint8Array(await readFile(path.join(dir, THUMBNAIL_FILE)));
				} catch (err) {
					if (isNotFound(err)) throw new WorkspaceError("not_found", `"${project.name}" has no thumbnail yet.`);
					throw err;
				}
			}),
		writeThumbnail: (workspaceId, projectId, png) => serial(() => writeThumbnailNow(workspaceId, projectId, png)),
		recent: () =>
			serial(async () => {
				const { live } = await workspaces();
				const items = (
					await Promise.all(live.map(async (w) => (await projectsIn(w)).map((project) => ({ project, workspaceName: w.name }))))
				)
					.flat()
					.filter((item) => item.project.openedAt !== null);
				return items.sort((a, b) => Date.parse(b.project.openedAt ?? "") - Date.parse(a.project.openedAt ?? "")).slice(0, RECENT_LIMIT);
			}),
		projectFolder: (workspaceId, projectId) => serial(async () => readProject((await findWorkspace(workspaceId)).workspace, projectId)),
		touchProject: (workspaceId, projectId, change = "edited") =>
			serial(async () => {
				const { dir, project } = await readProject((await findWorkspace(workspaceId)).workspace, projectId);
				const time = now().getTime();
				if (change === "opened") return writeManifest(dir, { ...project, openedAt: new Date(time).toISOString() });
				const updatedAt = new Date(Math.max(time, Date.parse(project.updatedAt) + 1)).toISOString();
				return writeManifest(dir, { ...project, updatedAt, openedAt: updatedAt });
			}),
	};
}
