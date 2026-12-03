"use client";

import type { StartOptions } from "@design-studio/editor-engine";
import type { FileList, PageList, Project } from "@design-studio/workspace";
import { AnimatePresence } from "motion/react";
import { memo, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agentUrlForServerOverride, listFiles, listPages, openWorkspace, renameProject } from "@/lib/api";
import { AgentSettingsDialog } from "../agent/AgentSettingsDialog";
import { AgentStatusBadge } from "../agent/AgentStatusBadge";
import { StudioEngineProvider, StudioUiProvider, useAgentSnapshot, useStudio, useStudioUi } from "../engine/StudioEngine";
import { AgentPanel } from "../studio/AgentPanel";
import { HomeLink, ProjectNameField } from "../studio/ProjectTitle";
import { RefreshIcon } from "../ui/icons";
import { CommandPalette, type PaletteAction, type PaletteGroup, useCommandPaletteShortcut } from "../workspace/CommandPalette";
import { Segmented } from "../workspace/Segmented";
import { CodeDock, type CodeDockHandle, MIN_CODE_HEIGHT } from "./CodeDock";
import { DevServerPill, LogDrawer, StageMessage } from "./DevServerViews";
import { PreviewStage } from "./PreviewStage";
import { FilesPanel, isDynamicRoute, PagesPanel } from "./SitePanels";
import { useDevServer } from "./useDevServer";
import { describeViewport, isViewport, VIEWPORT_OPTIONS, type Viewport } from "./viewports";
import "../workspace/editor.css";
import "../workspace/workspace.css";
import "./website.css";

type FileEntry = FileList["files"][number];
type SitePage = PageList["pages"][number];

/** What the agent's prompts say about the editor (read at send time). */
interface PromptState {
	route: string;
	viewport: Viewport;
	pageFile: string | null;
	openPath: string | null;
}

/**
 * The editor of a website project: the project's own Next.js dev server in device frames, its pages and files, a code
 * panel and the agent (the editor engine in agent-only mode, with the code tools working on this project).
 */
export function WebsiteEditor({ project, onStartError }: { project: Project; onStartError(err: unknown): void }) {
	const promptState = useRef<PromptState>({ route: "/", viewport: "desktop", pageFile: null, openPath: null });
	const options = useMemo<StartOptions>(
		() => ({
			mode: "agent-only",
			projectRef: { workspaceId: project.workspaceId, projectId: project.id, type: "website" },
			agentUrl: agentUrlForServerOverride(),
			promptContext: () => {
				const { route, viewport, pageFile, openPath } = promptState.current;
				const page = pageFile ? `${route} (${pageFile})` : route;
				const code = openPath ? ` ${openPath} is open in the code panel.` : "";
				return `The open project is a website (Next.js App Router, Tailwind CSS, TypeScript). The user is looking at the page ${page} in the preview at ${describeViewport(viewport)}.${code}`;
			},
		}),
		[project.workspaceId, project.id],
	);
	return (
		<StudioEngineProvider options={options} onStartError={onStartError}>
			<StudioUiProvider>
				<WebsiteWorkspace project={project} promptState={promptState} />
			</StudioUiProvider>
		</StudioEngineProvider>
	);
}

/** The agent panel's markup, owned by the engine once it starts: rendered once, never with other content. */
const AgentPanelIsland = memo(AgentPanel);

const PREFS_KEY = "vermilion.website";

interface Prefs {
	viewport: Viewport;
	codeOpen: boolean;
	codeHeight: number;
}

function readPrefs(): Prefs {
	const prefs: Prefs = { viewport: "desktop", codeOpen: false, codeHeight: 300 };
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
		if (typeof saved !== "object" || saved === null) return prefs;
		if ("viewport" in saved && isViewport(saved.viewport)) prefs.viewport = saved.viewport;
		if ("codeOpen" in saved && typeof saved.codeOpen === "boolean") prefs.codeOpen = saved.codeOpen;
		if ("codeHeight" in saved && typeof saved.codeHeight === "number" && Number.isFinite(saved.codeHeight)) {
			prefs.codeHeight = Math.max(MIN_CODE_HEIGHT, saved.codeHeight);
		}
	} catch {
		// Unreadable preferences: use the defaults.
	}
	return prefs;
}

/** Changes the agent's edits can make that hot reload may not pick up: routes, files added or removed, config. */
function siteSignature(pages: SitePage[], files: FileEntry[]): string {
	const config = files.filter((f) => /^(package\.json|tsconfig\.json|(next|postcss)\.config\.\w+)$/.test(f.path));
	return [pages.map((p) => p.route).join(","), files.map((f) => f.path).join(","), config.map((f) => `${f.path}:${f.size}`).join(",")].join(
		"|",
	);
}

function WebsiteWorkspace({ project, promptState }: { project: Project; promptState: RefObject<PromptState> }) {
	const { workspaceId, id: projectId } = project;
	const studio = useStudio();
	const ui = useStudioUi();
	const { openSettings } = ui;
	const snapshot = useAgentSnapshot();
	const codeRef = useRef<CodeDockHandle>(null);

	const [name, setName] = useState(project.name);
	const [prefs, setPrefs] = useState(readPrefs);
	const [route, setRoute] = useState("/");
	const [reloadKey, setReloadKey] = useState(0);
	const [openPath, setOpenPath] = useState<string | null>(null);
	const [logOpen, setLogOpen] = useState(false);
	const [pages, setPages] = useState<SitePage[] | null>(null);
	const [files, setFiles] = useState<FileEntry[] | null>(null);
	const [siteError, setSiteError] = useState<string | null>(null);
	const dev = useDevServer(workspaceId, projectId, logOpen);
	const running = dev.server?.state === "running" && dev.server.url ? dev.server.url : null;

	const { viewport, codeOpen, codeHeight } = prefs;
	useEffect(() => {
		localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
	}, [prefs]);
	const setViewport = useCallback((v: Viewport) => setPrefs((p) => ({ ...p, viewport: v })), []);
	const setCodeHeight = useCallback((h: number) => setPrefs((p) => ({ ...p, codeHeight: h })), []);

	const pageFile = pages?.find((p) => p.route === route)?.file ?? null;
	useEffect(() => {
		promptState.current = { route, viewport, pageFile, openPath };
	}, [promptState, route, viewport, pageFile, openPath]);

	/** Reloads pages and files; resolves with their signature (null when they couldn't be read). */
	const refreshSite = useCallback(async (): Promise<string | null> => {
		try {
			const [nextPages, nextFiles] = await Promise.all([listPages(workspaceId, projectId), listFiles(workspaceId, projectId)]);
			setPages(nextPages);
			setFiles(nextFiles);
			setSiteError(null);
			return siteSignature(nextPages, nextFiles);
		} catch (err) {
			setSiteError(err instanceof Error ? err.message : String(err));
			return null;
		}
	}, [workspaceId, projectId]);

	const signature = useRef<string | null>(null);
	useEffect(() => {
		void refreshSite().then((s) => {
			signature.current = s;
		});
	}, [refreshSite]);

	// The previewed page was deleted: go back to the home page.
	useEffect(() => {
		if (pages && !pages.some((p) => p.route === route) && pages.some((p) => p.route === "/")) setRoute("/");
	}, [pages, route]);

	const reloadPreview = useCallback(() => setReloadKey((k) => k + 1), []);

	const showCode = useCallback(
		(path?: string) => {
			setPrefs((p) => ({ ...p, codeOpen: true }));
			if (path) setOpenPath(path);
			else setOpenPath((current) => current ?? pageFile ?? "app/page.tsx");
		},
		[pageFile],
	);
	const toggleCode = useCallback(() => {
		if (codeOpen) setPrefs((p) => ({ ...p, codeOpen: false }));
		else showCode();
	}, [codeOpen, showCode]);

	// The dock reopens from preferences with no file chosen: open the current page's file.
	useEffect(() => {
		if (codeOpen && openPath === null && pages) setOpenPath(pageFile ?? "app/page.tsx");
	}, [codeOpen, openPath, pages, pageFile]);

	// After each agent run: refresh pages, files and the open file; reload the preview when the run changed what hot
	// reload may miss (routes, added or removed files, config).
	useEffect(() => {
		if (!studio) return;
		let busy = studio.agent.getSnapshot().busy;
		return studio.agent.subscribe(() => {
			const now = studio.agent.getSnapshot().busy;
			if (busy && !now) {
				const before = signature.current;
				void refreshSite().then(async (after) => {
					signature.current = after ?? before;
					await codeRef.current?.reloadIfClean();
					if (after !== null && before !== null && after !== before) window.setTimeout(reloadPreview, 1200);
				});
			}
			busy = now;
		});
	}, [studio, refreshSite, reloadPreview]);

	useEffect(() => (studio ? studio.onOpenAgentSettings(openSettings) : undefined), [studio, openSettings]);

	// Ctrl+L: show or hide the agent (the engine wires #agentToggle).
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyL") return;
			if (document.querySelector('[aria-modal="true"]')) return;
			e.preventDefault();
			document.getElementById("agentToggle")?.click();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	/** Leaves for another page after saving the open file (a full page load: the engine starts once per page). */
	const leave = useCallback((href: string) => {
		const go = () => window.location.assign(href);
		const flush = codeRef.current?.flush();
		if (flush) flush.then(go, go);
		else go();
	}, []);

	const rename = useCallback(
		async (next: string) => {
			setName((await renameProject(workspaceId, projectId, next)).name);
		},
		[workspaceId, projectId],
	);

	const routes = (pages ?? []).filter((p) => !isDynamicRoute(p.route)).map((p) => p.route);
	if (!routes.includes(route)) routes.unshift(route);

	// Dialogs render next to the editor, not inside it: a modal makes the editor inert.
	return (
		<>
			<div className="site-editor">
				<header className="topbar ui site-topbar">
					<div className="brand">
						<HomeLink leave={leave} />
						<div className="project-title">
							<ProjectNameField name={name} onRename={rename} />
							<DevServerPill server={dev.server} logOpen={logOpen} onToggleLog={() => setLogOpen((v) => !v)} />
						</div>
					</div>
					<div className="site-toolbar">
						<Segmented label="Viewport" value={viewport} options={VIEWPORT_OPTIONS} onChange={setViewport} />
						<span className="site-select-wrap">
							<select className="site-select" aria-label="Page" value={route} onChange={(e) => setRoute(e.target.value)}>
								{routes.map((r) => (
									<option key={r} value={r}>
										{r}
									</option>
								))}
							</select>
						</span>
						<button
							type="button"
							className="icon-btn"
							title="Reload preview"
							aria-label="Reload preview"
							disabled={!running}
							onClick={reloadPreview}
						>
							<RefreshIcon size={16} />
						</button>
					</div>
					<div className="topbar-right">
						<button
							type="button"
							className={codeOpen ? "btn site-code-toggle active" : "btn site-code-toggle"}
							aria-pressed={codeOpen}
							title="Show or hide the code"
							onClick={toggleCode}
						>
							Code
						</button>
						<AgentStatusBadge />
						<button type="button" className="btn agent-toggle" id="agentToggle" title="Agent (Ctrl+L)">
							Agent
						</button>
					</div>
				</header>

				<aside className="site-side ui" aria-label="Pages and files">
					<PagesPanel pages={pages} route={route} onRoute={setRoute} />
					<FilesPanel files={files} openPath={codeOpen ? openPath : null} onOpen={showCode} />
					{siteError && (
						<p className="site-side-error" role="alert">
							Couldn&apos;t read the project. {siteError}
							<button type="button" className="vm-link-btn" onClick={() => void refreshSite()}>
								Retry
							</button>
						</p>
					)}
				</aside>

				<main className="site-main ui">
					<div className="site-stage">
						{running ? (
							<PreviewStage url={running} route={route} viewport={viewport} reloadKey={reloadKey} />
						) : (
							<StageMessage server={dev.server} requestError={dev.requestError} onStart={dev.start} onShowLog={() => setLogOpen(true)} />
						)}
						{logOpen && <LogDrawer server={dev.server} onClose={() => setLogOpen(false)} onRestart={dev.restart} />}
					</div>
					<CodeDock
						ref={codeRef}
						workspaceId={workspaceId}
						projectId={projectId}
						path={openPath}
						open={codeOpen}
						height={codeHeight}
						onResize={setCodeHeight}
						onClose={toggleCode}
					/>
				</main>

				<AgentPanelIsland />
			</div>

			<WebsitePalette
				workspaceId={workspaceId}
				pages={pages}
				files={files}
				leave={leave}
				onRoute={setRoute}
				onOpenFile={showCode}
				onToggleCode={toggleCode}
				onReload={reloadPreview}
				onRestart={dev.restart}
			/>
			<AnimatePresence>
				{ui.settingsOpen && studio && snapshot && (
					<AgentSettingsDialog key="agent-settings" studio={studio} snapshot={snapshot} onClose={ui.closeSettings} />
				)}
			</AnimatePresence>
		</>
	);
}

interface WebsitePaletteProps {
	workspaceId: string;
	pages: SitePage[] | null;
	files: FileEntry[] | null;
	leave(href: string): void;
	onRoute(route: string): void;
	onOpenFile(path: string): void;
	onToggleCode(): void;
	onReload(): void;
	onRestart(): void;
}

/** Ctrl+K in the website editor: the site's pages and files, projects of the workspace, and actions. */
function WebsitePalette({ workspaceId, pages, files, leave, onRoute, onOpenFile, onToggleCode, onReload, onRestart }: WebsitePaletteProps) {
	const ui = useStudioUi();
	const { openSettings } = ui;
	const [open, setOpen] = useState(false);
	const toggle = useCallback(() => setOpen((v) => !v), []);
	const close = useCallback(() => setOpen(false), []);
	useCommandPaletteShortcut(toggle);

	const groups = useMemo<PaletteGroup[]>(
		() => [
			{
				id: "page",
				label: "Pages",
				idleLimit: 6,
				items: (pages ?? [])
					.filter((p) => !isDynamicRoute(p.route))
					.map((p) => ({
						id: encodeURIComponent(p.route),
						label: p.route,
						detail: p.file,
						keywords: "page route",
						run: () => onRoute(p.route),
					})),
			},
			{
				id: "file",
				label: "Files",
				idleLimit: 0,
				items: (files ?? [])
					.filter((f) => f.text)
					.map((f) => ({ id: encodeURIComponent(f.path), label: f.path, run: () => onOpenFile(f.path) })),
			},
		],
		[pages, files, onRoute, onOpenFile],
	);

	const actions = useMemo<PaletteAction[]>(
		() => [
			{ id: "new-design", label: "New design", keywords: "create project website canvas", run: () => leave("/?new=1") },
			{ id: "home", label: "Go to Home", keywords: "start", run: () => leave("/") },
			{ id: "projects", label: "All projects", keywords: "list browse", run: () => leave("/projects") },
			{ id: "toggle-code", label: "Show or hide code", keywords: "editor files panel", run: onToggleCode },
			{ id: "reload-preview", label: "Reload preview", keywords: "refresh", run: onReload },
			{ id: "restart-dev", label: "Restart dev server", keywords: "next server log", run: onRestart },
			{ id: "agent-settings", label: "Agent settings", keywords: "model key claude", run: openSettings },
		],
		[leave, onToggleCode, onReload, onRestart, openSettings],
	);

	const switchWorkspace = useCallback(
		async (id: string) => {
			await openWorkspace(id);
			leave("/");
		},
		[leave],
	);

	return (
		<AnimatePresence>
			{open && !ui.settingsOpen && (
				<CommandPalette
					key="palette"
					workspaceId={workspaceId}
					groups={groups}
					actions={actions}
					searchLabel="pages, files, projects and actions"
					onSwitchWorkspace={switchWorkspace}
					onClose={close}
				/>
			)}
		</AnimatePresence>
	);
}
