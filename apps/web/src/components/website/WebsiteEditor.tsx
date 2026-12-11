"use client";

import type { StartOptions } from "@design-studio/editor-engine";
import type { MediaFile, Project } from "@design-studio/workspace";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
	type CSSProperties,
	memo,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { agentUrlForServerOverride, openWorkspace, renameProject } from "@/lib/api";
import { AgentSettingsDialog } from "../agent/AgentSettingsDialog";
import { StudioEngineProvider, StudioUiProvider, useAgentSnapshot, useStudio, useStudioUi } from "../engine/StudioEngine";
import { AgentPanel } from "../studio/AgentPanel";
import { HomeLink, ProjectNameField } from "../studio/ProjectTitle";
import { RefreshIcon } from "../ui/icons";
import { CommandPalette, type PaletteAction, type PaletteGroup, useCommandPaletteShortcut } from "../workspace/CommandPalette";
import { PendingPrompt } from "../workspace/PendingPrompt";
import { PreviewBrowser } from "../workspace/PreviewBrowser";
import { Segmented } from "../workspace/Segmented";
import { useServerStatus } from "../workspace/useServerStatus";
import { AgentActivityStrip, AgentRunChip, ChangedFilesChip } from "./AgentActivityStrip";
import { CodeEditor, type CodeEditorHandle } from "./CodeEditor";
import { CompileBar, CompileErrorOverlay, DevServerPill, LogDrawer, StageMessage } from "./DevServerViews";
import { LibraryPanel } from "./LibraryPanel";
import { type CompileState, type FileEntry, isConfigFile, type LiveEvent, type SitePage } from "./live";
import { AddMediaButton, MediaDropZone, MediaUploadList, useMediaUploads } from "./MediaUploads";
import { mediaPrompt } from "./media";
import { PreviewStage } from "./PreviewStage";
import { PublishButton } from "./PublishButton";
import { ScreensView } from "./ScreensView";
import { FilesPanel, isDynamicRoute, ProjectPanel } from "./SitePanels";
import { useAgentActivity } from "./useAgentActivity";
import { useDevServer } from "./useDevServer";
import { useRunTitle } from "./useRunTitle";
import { useSiteFiles } from "./useSiteFiles";
import { describeViewport, isViewport, VIEWPORT_OPTIONS, type Viewport } from "./viewports";
import "../workspace/editor.css";
import "../workspace/workspace.css";
import "./website.css";

/** What the agent's prompts say about the editor (read at send time). */
interface PromptState {
	route: string;
	viewport: Viewport;
	pageFile: string | null;
	openPath: string | null;
	view: View;
}

/**
 * The editor of a website project: the agent on the left (the editor engine in agent-only mode, with the code tools
 * working on this project), and either the project's own Next.js dev server in device frames (Preview) or its
 * structure, files and an editor (Code).
 */
export function WebsiteEditor({ project, onStartError }: { project: Project; onStartError(err: unknown): void }) {
	const promptState = useRef<PromptState>({ route: "/", viewport: "desktop", pageFile: null, openPath: null, view: "preview" });
	const options = useMemo<StartOptions>(
		() => ({
			mode: "agent-only",
			projectRef: { workspaceId: project.workspaceId, projectId: project.id, type: project.type },
			agentUrl: agentUrlForServerOverride(),
			promptContext: () => {
				const { route, viewport, pageFile, openPath, view } = promptState.current;
				const page = pageFile ? `${route} (${pageFile})` : route;
				const kind =
					project.type === "app"
						? "a web app (Next.js App Router, Tailwind CSS, TypeScript; local JSON data and a small localStorage store, no backend)"
						: "a website (Next.js App Router, Tailwind CSS, TypeScript)";
				if (view === "screens") {
					return `The open project is ${kind}. The user is looking at the map of its screens and the links between them; the preview shows ${page}.`;
				}
				const code = openPath ? ` ${openPath} is open in the code view.` : "";
				return `The open project is ${kind}. The user is looking at the page ${page} in the preview at ${describeViewport(viewport)}.${code}`;
			},
		}),
		[project.workspaceId, project.id, project.type],
	);
	return (
		<StudioEngineProvider options={options} onStartError={onStartError}>
			<StudioUiProvider>
				<WebsiteWorkspace project={project} promptState={promptState} />
			</StudioUiProvider>
		</StudioEngineProvider>
	);
}

/** The agent panel's markup, owned by the engine once it starts: React renders it once (only its context chip changes). */
const AgentPanelIsland = memo(AgentPanel);

/** The editor's preferences (viewport, agent panel); the view (Preview, Code, Screens) is kept per project. */
const PREFS_KEY = "vermilion.website";
const viewKey = (projectId: string) => `${PREFS_KEY}.${projectId}`;

/** The main area shows the site in device frames, the project's code, or the map of its screens. */
type View = "preview" | "code" | "screens";
const VIEW_OPTIONS: readonly { value: View; label: string }[] = [
	{ value: "preview", label: "Preview" },
	{ value: "code", label: "Code" },
	{ value: "screens", label: "Screens" },
];

const AGENT_WIDTH = { min: 360, max: 480, initial: 400 };

interface Prefs {
	viewport: Viewport;
	view: View;
	agentWidth: number;
	/** The agent panel shows (kept here too, so the first frame already has the final layout). */
	agentOpen: boolean;
}

function readPrefs(projectId: string): Prefs {
	const prefs: Prefs = { viewport: "desktop", view: "preview", agentWidth: AGENT_WIDTH.initial, agentOpen: true };
	try {
		const own: unknown = JSON.parse(localStorage.getItem(viewKey(projectId)) ?? "null");
		const savedView = typeof own === "object" && own !== null && "view" in own ? VIEW_OPTIONS.find((o) => o.value === own.view) : undefined;
		if (savedView) prefs.view = savedView.value;
		const saved: unknown = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null");
		if (typeof saved !== "object" || saved === null) return prefs;
		if ("viewport" in saved && isViewport(saved.viewport)) prefs.viewport = saved.viewport;
		if ("agentWidth" in saved && typeof saved.agentWidth === "number" && Number.isFinite(saved.agentWidth)) {
			prefs.agentWidth = Math.min(AGENT_WIDTH.max, Math.max(AGENT_WIDTH.min, saved.agentWidth));
		}
		if ("agentOpen" in saved && typeof saved.agentOpen === "boolean") prefs.agentOpen = saved.agentOpen;
	} catch {
		// Unreadable preferences: use the defaults.
	}
	return prefs;
}

/**
 * After a config file changed the preview reloads once: when Next isn't rebuilding and no other change came for this
 * long (a batch of writes, a restart's rebuild), so a burst of changes is one reload.
 */
const RELOAD_SETTLE_MS = 800;
/** A rebuild that finishes this long after an agent edit is that edit's hot reload ("Updated"). */
const EDIT_BEFORE_RELOAD_MS = 10_000;
/** The agent's edit can be reported up to this long after the rebuild it caused (the watcher batches changes). */
const RELOAD_BEFORE_EDIT_MS = 1500;
/** How long the "files changed" chip stays in the preview after the agent's latest change. */
const CHANGES_CHIP_MS = 5000;

const IDLE_COMPILE: CompileState = { state: "ok", message: null, file: null, line: null };

/** Quick rebuilds still show "Updating…" this long, so it reads as a step rather than a flicker. */
const MIN_COMPILING_MS = 700;

/** `active`, held true for at least `ms` once it turns true. */
function useHeld(active: boolean, ms: number): boolean {
	const [held, setHeld] = useState(active);
	const since = useRef(0);
	useEffect(() => {
		if (active) {
			since.current = Date.now();
			setHeld(true);
			return;
		}
		const timer = window.setTimeout(() => setHeld(false), Math.max(0, since.current + ms - Date.now()));
		return () => window.clearTimeout(timer);
	}, [active, ms]);
	return held;
}

/** How long "Updated" stays on the frames. */
const UPDATED_MS = 1800;

/** True for `ms` after `key` changes (not initially). */
function useFlag(key: number, ms: number): boolean {
	const [on, setOn] = useState(false);
	useEffect(() => {
		if (key === 0) return;
		setOn(true);
		const timer = window.setTimeout(() => setOn(false), ms);
		return () => window.clearTimeout(timer);
	}, [key, ms]);
	return on;
}

/**
 * Whether the agent panel shows. React renders `.agent-open` from the first frame (`initial`, the saved preference);
 * once started, the engine toggles that class on the panel's parent (`host`) and this follows it.
 */
function useAgentPanelOpen(host: RefObject<HTMLElement | null>, initial: boolean): boolean {
	const [open, setOpen] = useState(initial);
	useEffect(() => {
		const el = host.current;
		if (!el) return;
		const read = () => setOpen(el.classList.contains("agent-open"));
		read();
		const observer = new MutationObserver(read);
		observer.observe(el, { attributes: true, attributeFilter: ["class"] });
		return () => observer.disconnect();
	}, [host]);
	return open;
}

/** The agent toggle's icon: a window with its left panel. */
function PanelLeftIcon() {
	return (
		<svg
			width={16}
			height={16}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			aria-hidden="true"
			focusable="false"
		>
			<rect x="3.75" y="4.75" width="16.5" height="14.5" rx="2.25" />
			<path d="M9.25 4.75v14.5" />
		</svg>
	);
}

/** Puts `text` in the agent's composer (after a draft the user already typed) and focuses it, without sending. */
function fillComposer(text: string) {
	const input = document.getElementById("agentInput");
	if (!(input instanceof HTMLTextAreaElement)) return;
	const draft = input.value.trimEnd();
	input.value = draft ? `${draft}\n${text}` : text;
	// The engine sizes the composer and enables Send on input.
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.focus();
	input.setSelectionRange(input.value.length, input.value.length);
}

/** The prompt "Ask the agent to fix it" sends. */
function fixPrompt({ message, file, line }: CompileState): string {
	const where = file ? ` in ${file}${line ? ` at line ${line}` : ""}` : "";
	return `The site doesn't compile. Fix this error${where}, then check the page again:\n\n${message ?? "(Next.js gave no message; check the dev server log.)"}`;
}

function WebsiteWorkspace({ project, promptState }: { project: Project; promptState: RefObject<PromptState> }) {
	const { workspaceId, id: projectId } = project;
	const studio = useStudio();
	const ui = useStudioUi();
	const { openSettings } = ui;
	const snapshot = useAgentSnapshot();
	const codeRef = useRef<CodeEditorHandle>(null);
	const editorRef = useRef<HTMLDivElement>(null);
	const viewsRef = useRef<HTMLDivElement>(null);
	const [prefs, setPrefs] = useState(() => readPrefs(projectId));
	const agentOpen = useAgentPanelOpen(editorRef, prefs.agentOpen);
	// The engine starts with its own saved state (shared with the canvas editor): this editor's choice wins.
	const openAtStart = useRef(prefs.agentOpen);
	useLayoutEffect(() => {
		if (!studio) return;
		const engineOpen = editorRef.current?.classList.contains("agent-open") ?? openAtStart.current;
		if (engineOpen === openAtStart.current) return;
		if (openAtStart.current) studio.agent.open();
		else document.getElementById("agentClose")?.click();
	}, [studio]);
	useEffect(() => setPrefs((p) => (p.agentOpen === agentOpen ? p : { ...p, agentOpen })), [agentOpen]);

	const [name, setName] = useState(project.name);
	const [route, setRoute] = useState("/");
	const [reloadKey, setReloadKey] = useState(0);
	const [flashKey, setFlashKey] = useState(0);
	const [openPath, setOpenPath] = useState<string | null>(null);
	/** The file tree shows only public/images and public/videos. */
	const [mediaOnly, setMediaOnly] = useState(false);
	const [logOpen, setLogOpen] = useState(false);
	const [libraryOpen, setLibraryOpen] = useState(false);
	const closeLog = useCallback(() => setLogOpen(false), []);
	const [compile, setCompile] = useState<CompileState>(IDLE_COMPILE);
	/** Files the agent changed lately, for the preview's chip (newest last). */
	const [agentChanges, setAgentChanges] = useState<string[]>([]);
	/** Bumped by changes that can move the screen map (pages, files). */
	const [flowKey, setFlowKey] = useState(0);
	// Online, the server pushes the project's changes; otherwise the editor falls back to asking.
	const live = snapshot?.connection === "online";
	const site = useSiteFiles(workspaceId, projectId);
	const { files, pages } = site;
	const dev = useDevServer(workspaceId, projectId, logOpen, live);
	const activity = useAgentActivity(studio);
	useRunTitle(name, activity.busy);
	const { state: serverStatus, refresh: refreshServerStatus } = useServerStatus();
	const running = dev.server?.state === "running" && dev.server.url ? dev.server.url : null;
	// Uploaded media shows in the tree through the live `files` event; offline, the editor adds the row itself.
	const { applyFiles } = site;
	const onUploaded = useCallback(
		(file: MediaFile) => {
			if (!live) applyFiles({ kind: "files", added: [file.path], changed: [], removed: [], by: "user" });
		},
		[live, applyFiles],
	);
	const media = useMediaUploads(workspaceId, projectId, onUploaded);
	const promptToUse = useCallback(
		(file: MediaFile) => {
			studio?.agent.open();
			fillComposer(mediaPrompt(file));
		},
		[studio],
	);
	const compiling = useHeld(compile.state === "compiling", MIN_COMPILING_MS);
	const updated = useFlag(flashKey, UPDATED_MS);
	// A landed update wins over a rebuild still shown for its minimum time (or started by the agent's next check).
	const previewStatus = updated ? "updated" : compiling ? "compiling" : null;

	const { viewport, view, agentWidth } = prefs;
	useEffect(() => {
		const { view: projectView, ...shared } = prefs;
		localStorage.setItem(PREFS_KEY, JSON.stringify(shared));
		localStorage.setItem(viewKey(projectId), JSON.stringify({ view: projectView }));
	}, [prefs, projectId]);
	const setViewport = useCallback((v: Viewport) => setPrefs((p) => ({ ...p, viewport: v })), []);
	const setView = useCallback((v: View) => setPrefs((p) => ({ ...p, view: v })), []);

	const pageFile = pages?.find((p) => p.route === route)?.file ?? null;
	useEffect(() => {
		promptState.current = { route, viewport, pageFile, openPath: view === "code" ? openPath : null, view };
	}, [promptState, route, viewport, pageFile, openPath, view]);

	// The previewed page was deleted: go back to the home page.
	useEffect(() => {
		if (pages && !pages.some((p) => p.route === route) && pages.some((p) => p.route === "/")) setRoute("/");
	}, [pages, route]);

	// The Code view opens on the current page's file until the user picks one.
	useEffect(() => {
		if (view === "code" && openPath === null && pages) setOpenPath(pageFile ?? "app/page.tsx");
	}, [view, openPath, pages, pageFile]);

	const reloadPreview = useCallback(() => setReloadKey((k) => k + 1), []);
	/** Reload requests since the last reload (config changes); 0: none waiting. */
	const [reloadWanted, setReloadWanted] = useState(0);
	const rebuilding = compile.state === "compiling";
	useEffect(() => {
		if (reloadWanted === 0 || rebuilding) return;
		const timer = window.setTimeout(() => {
			setReloadWanted(0);
			reloadPreview();
		}, RELOAD_SETTLE_MS);
		return () => window.clearTimeout(timer);
	}, [reloadWanted, rebuilding, reloadPreview]);

	/** Shows `path` in the Code view (at `line`, 1-based, when given). */
	const showCode = useCallback(
		(path: string, line: number | null = null) => {
			setView("code");
			setOpenPath(path);
			// Once the view is shown: a hidden editor can't scroll to a line.
			if (line !== null) requestAnimationFrame(() => codeRef.current?.reveal(path, line));
		},
		[setView],
	);
	const showFile = useCallback((path: string) => showCode(path), [showCode]);

	/** A page picked in the Code view's structure: its file opens, and the preview follows. */
	const openPage = useCallback(
		(next: string) => {
			setRoute(next);
			const file = pages?.find((p) => p.route === next)?.file;
			if (file) setOpenPath(file);
		},
		[pages],
	);

	// Live project events. An agent edit that hot-reloads flashes "Updated" on the frames; a config change reloads them.
	// The watcher batches file changes, so Next's rebuild can finish before or after the agent's `files` event arrives:
	// whichever comes second pairs with the first if it is recent enough.
	const lastAgentEdit = useRef(0);
	const lastHotReload = useRef(0);
	const changesTimer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(changesTimer.current), []);
	const onProjectEvent = useEffectEvent((event: LiveEvent) => {
		switch (event.kind) {
			case "files": {
				site.applyFiles(event);
				setFlowKey((k) => k + 1);
				const touched = [...event.added, ...event.changed, ...event.removed];
				if (openPath && touched.includes(openPath)) void codeRef.current?.diskChanged(openPath);
				if (event.by === "agent") {
					if (Date.now() - lastHotReload.current < RELOAD_BEFORE_EDIT_MS) {
						lastHotReload.current = 0;
						setFlashKey((k) => k + 1);
					} else {
						lastAgentEdit.current = Date.now();
					}
					const edited = [...event.added, ...event.changed];
					if (edited.length > 0) {
						setAgentChanges((prev) => [...prev.filter((p) => !edited.includes(p)), ...edited]);
						window.clearTimeout(changesTimer.current);
						changesTimer.current = window.setTimeout(() => setAgentChanges([]), CHANGES_CHIP_MS);
					}
				}
				if (touched.some(isConfigFile)) setReloadWanted((n) => n + 1);
				break;
			}
			case "pages":
				site.setPages(event.pages);
				setFlowKey((k) => k + 1);
				break;
			case "dev":
				dev.applyState(event);
				break;
			case "log":
				dev.appendLog(event.lines);
				break;
			case "compile": {
				const { kind: _, ...next } = event;
				if (next.state === "ok" && compile.state === "compiling") {
					if (Date.now() - lastAgentEdit.current < EDIT_BEFORE_RELOAD_MS) {
						lastAgentEdit.current = 0;
						setFlashKey((k) => k + 1);
					} else {
						lastHotReload.current = Date.now();
					}
				}
				setCompile(next);
				break;
			}
		}
	});
	useEffect(() => (studio ? studio.onProjectEvent(onProjectEvent) : undefined), [studio]);

	// Back online after a lost connection: re-read what may have changed meanwhile (null: never online yet).
	const wasLive = useRef<boolean | null>(null);
	const catchUp = useEffectEvent(() => {
		void site.refresh();
		setFlowKey((k) => k + 1);
		if (openPath) void codeRef.current?.diskChanged(openPath);
	});
	useEffect(() => {
		if (live && wasLive.current === false) catchUp();
		if (live || wasLive.current !== null) wasLive.current = live;
	}, [live]);

	const askAgentAbout = useCallback(
		(text: string) => {
			studio?.agent.open();
			fillComposer(text);
		},
		[studio],
	);

	const askAgentToFix = useCallback(() => {
		studio?.agent.prompt(fixPrompt(compile));
	}, [studio, compile]);

	useEffect(() => (studio ? studio.onOpenAgentSettings(openSettings) : undefined), [studio, openSettings]);

	// Ctrl+L: show or hide the agent (the engine wires #agentToggle). Alt+1 / Alt+2: Preview / Code.
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (document.querySelector('[aria-modal="true"]')) return;
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyL") {
				e.preventDefault();
				document.getElementById("agentToggle")?.click();
			} else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^Digit[123]$/.test(e.code)) {
				e.preventDefault();
				setView(VIEW_OPTIONS[Number(e.code.slice(5)) - 1].value);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [setView]);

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

	/** Drags the agent panel's edge (its width is kept between visits). */
	const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		const handle = e.currentTarget;
		handle.setPointerCapture(e.pointerId);
		const x0 = e.clientX;
		const w0 = agentWidth;
		const move = (ev: PointerEvent) =>
			setPrefs((p) => ({ ...p, agentWidth: Math.min(AGENT_WIDTH.max, Math.max(AGENT_WIDTH.min, w0 + ev.clientX - x0)) }));
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
	};

	const routes = (pages ?? []).filter((p) => !isDynamicRoute(p.route)).map((p) => p.route);
	if (!routes.includes(route)) routes.unshift(route);
	const viewportLabel = VIEWPORT_OPTIONS.find((o) => o.value === viewport)?.label ?? "";
	const agentContext = view === "code" && openPath ? openPath : view === "screens" ? `Screens · ${route}` : `${route} · ${viewportLabel}`;
	const preview = view === "preview";
	const code = view === "code";
	const screens = view === "screens";

	// Dialogs render next to the editor, not inside it: a modal makes the editor inert.
	return (
		<MotionConfig reducedMotion="user">
			<div
				ref={editorRef}
				className={agentOpen ? "site-editor agent-open" : "site-editor"}
				style={{ "--agent-w": `${agentWidth}px` } as CSSProperties}
			>
				<header className="topbar ui site-topbar">
					<div className="brand">
						<HomeLink leave={leave} />
						{/* The engine toggles the panel (and this button's .active) on click. */}
						<button
							type="button"
							className="icon-btn site-agent-toggle"
							id="agentToggle"
							title="Agent  Ctrl+L"
							aria-label="Show or hide the agent"
							aria-pressed={agentOpen}
						>
							<PanelLeftIcon />
						</button>
						<div className="project-title">
							<ProjectNameField name={name} onRename={rename} />
							<DevServerPill server={dev.server} logOpen={logOpen} onToggleLog={() => setLogOpen((v) => !v)} />
						</div>
						<AgentRunChip activity={activity} onOpen={() => studio?.agent.open()} />
					</div>
					<div className="site-toolbar">
						<span className="site-view-switch" title="Preview (Alt+1) · Code (Alt+2) · Screens (Alt+3)">
							<Segmented label="View" value={view} options={VIEW_OPTIONS} onChange={setView} />
						</span>
						<button type="button" className="btn small" aria-pressed={libraryOpen} onClick={() => setLibraryOpen((v) => !v)}>
							Library
						</button>
						<AnimatePresence initial={false}>
							{preview && (
								<motion.div
									key="preview-tools"
									className="site-preview-tools"
									initial={{ opacity: 0 }}
									animate={{ opacity: 1 }}
									exit={{ opacity: 0 }}
									transition={{ duration: 0.16 }}
								>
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
								</motion.div>
							)}
						</AnimatePresence>
					</div>
					<PublishButton
						workspaceId={workspaceId}
						projectId={projectId}
						filesKey={flowKey}
						agentBusy={activity.busy}
						onAskAgent={askAgentAbout}
					/>
				</header>

				<AgentPanelIsland side="left" context={agentContext} library />
				<div className="site-agent-resizer" aria-hidden="true" onPointerDown={startResize} />

				<main className="site-main ui">
					<AgentActivityStrip activity={activity} show={!agentOpen} onOpenFile={showFile} />
					{serverStatus.kind === "ok" && (
						<div className="site-notices">
							<PreviewBrowser renderer={serverStatus.status.renderer} onChange={refreshServerStatus} variant="bar" />
						</div>
					)}
					<div className="site-views" ref={viewsRef}>
						<section
							className="site-view"
							data-active={preview || undefined}
							inert={!preview}
							aria-label="Preview"
							data-testid="preview-view"
						>
							<div className="site-stage">
								{running ? (
									<>
										<PreviewStage url={running} route={route} viewport={viewport} reloadKey={reloadKey} status={previewStatus} />
										<CompileBar active={previewStatus === "compiling"} />
										<CompileErrorOverlay
											compile={compile}
											agentBusy={activity.busy}
											onOpenFile={showCode}
											onAskAgent={askAgentToFix}
											onShowLog={() => setLogOpen(true)}
										/>
										<ChangedFilesChip paths={agentChanges} onView={showFile} />
									</>
								) : (
									<StageMessage
										server={dev.server}
										restarting={dev.restarting}
										requestError={dev.requestError}
										onStart={dev.start}
										onShowLog={() => setLogOpen(true)}
									/>
								)}
								{preview && (
									<MediaUploadList uploads={media.uploads} onOpen={showFile} onUse={promptToUse} onDismiss={media.dismiss} floating />
								)}
							</div>
						</section>
						<section
							className="site-view site-code-view"
							data-active={code || undefined}
							inert={!code}
							aria-label="Code"
							data-testid="code-view"
						>
							<aside className="site-code-side" aria-label="Project">
								<ProjectPanel
									pages={pages}
									files={files}
									route={route}
									onRoute={openPage}
									mediaOnly={mediaOnly}
									onToggleMediaOnly={() => setMediaOnly((v) => !v)}
								/>
								<FilesPanel
									files={files}
									error={site.error}
									openPath={openPath}
									marks={site.marks}
									working={activity.files}
									mediaOnly={mediaOnly}
									onShowAll={() => setMediaOnly(false)}
									actions={<AddMediaButton onFiles={media.add} />}
									notice={<MediaUploadList uploads={media.uploads} onOpen={showFile} onUse={promptToUse} onDismiss={media.dismiss} />}
									onOpen={showFile}
									onRetry={() => void site.refresh()}
								/>
							</aside>
							<CodeEditor
								ref={codeRef}
								workspaceId={workspaceId}
								projectId={projectId}
								path={openPath}
								bytes={(openPath && files?.find((f) => f.path === openPath)?.size) || null}
								active={code}
							/>
						</section>
						<section
							className="site-view site-screens-view"
							data-active={screens || undefined}
							inert={!screens}
							aria-label="Screens"
							data-testid="screens-view"
						>
							<ScreensView
								workspaceId={workspaceId}
								projectId={projectId}
								active={screens}
								refreshKey={flowKey}
								devUrl={running}
								route={route}
								onOpenRoute={(next) => {
									setRoute(next);
									setView("preview");
								}}
								onOpenCode={showCode}
							/>
						</section>
						<AnimatePresence>
							{libraryOpen && (
								<LibraryPanel
									key="library"
									onClose={() => setLibraryOpen(false)}
									onAdd={(skill) => {
										setLibraryOpen(false);
										studio?.agent.open();
										fillComposer(skill.prompt);
									}}
								/>
							)}
							{logOpen && <LogDrawer key="log" server={dev.server} onClose={closeLog} onRestart={dev.restart} />}
						</AnimatePresence>
						<MediaDropZone target={viewsRef} enabled={!screens} onFiles={media.add} />
					</div>
				</main>
			</div>

			<PendingPrompt projectId={projectId} />
			<WebsitePalette
				workspaceId={workspaceId}
				projectId={projectId}
				pages={pages}
				files={files}
				leave={leave}
				onRoute={setRoute}
				onOpenFile={showFile}
				onShowView={setView}
				onReload={reloadPreview}
				onRestart={dev.restart}
			/>
			<AnimatePresence>
				{ui.settingsOpen && studio && snapshot && (
					<AgentSettingsDialog key="agent-settings" studio={studio} snapshot={snapshot} onClose={ui.closeSettings} />
				)}
			</AnimatePresence>
		</MotionConfig>
	);
}

interface WebsitePaletteProps {
	workspaceId: string;
	projectId: string;
	pages: SitePage[] | null;
	files: FileEntry[] | null;
	leave(href: string): void;
	onRoute(route: string): void;
	onOpenFile(path: string): void;
	onShowView(view: View): void;
	onReload(): void;
	onRestart(): void;
}

/** Ctrl+K in the website editor: the site's pages and files, projects of the workspace, and actions. */
function WebsitePalette({
	workspaceId,
	projectId,
	pages,
	files,
	leave,
	onRoute,
	onOpenFile,
	onShowView,
	onReload,
	onRestart,
}: WebsitePaletteProps) {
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
			{ id: "show-preview", label: "Show the preview", keywords: "site frames view", run: () => onShowView("preview") },
			{ id: "show-code", label: "Show the code", keywords: "editor files view", run: () => onShowView("code") },
			{ id: "show-screens", label: "Show the screens", keywords: "map flow links pages view", run: () => onShowView("screens") },
			{ id: "reload-preview", label: "Reload preview", keywords: "refresh", run: onReload },
			{ id: "restart-dev", label: "Restart dev server", keywords: "next server log", run: onRestart },
			{ id: "agent-settings", label: "Agent settings", keywords: "model key claude", run: openSettings },
		],
		[leave, onShowView, onReload, onRestart, openSettings],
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
					currentProjectId={projectId}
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
