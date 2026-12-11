"use client";

import type { StartOptions } from "@design-studio/editor-engine";
import { Id, isCodeProjectType, type Project } from "@design-studio/workspace";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiRequestError, agentUrlForServerOverride, getProject, openWorkspace } from "@/lib/api";
import { leaveEditor } from "@/lib/leaveEditor";
import { createProjectBackend } from "@/lib/projectBackend";
import { useStudio, useStudioUi } from "../engine/StudioEngine";
import { Studio } from "../studio/Studio";
import { WebsiteEditor } from "../website/WebsiteEditor";
import { CommandPalette, type PaletteAction, useCommandPaletteShortcut } from "./CommandPalette";
import { PendingPrompt } from "./PendingPrompt";
import { ErrorState, OfflineState } from "./StateViews";
import { errorMessage } from "./WorkspaceContext";
import "./workspace.css";

type EditorState =
	| { kind: "loading" }
	| { kind: "canvas"; options: StartOptions }
	| { kind: "code"; project: Project }
	| { kind: "not_found" }
	| { kind: "offline" }
	| { kind: "error"; message: string };

function failure(err: unknown): EditorState {
	if (err instanceof ApiRequestError && err.code === "not_found") return { kind: "not_found" };
	if (err instanceof ApiRequestError && err.code === "offline") return { kind: "offline" };
	return { kind: "error", message: errorMessage(err) };
}

/** The editor for one project: loads it from the local server, then starts the canvas studio or the code editor (websites and web apps) on it. */
export function ProjectEditor({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
	const [state, setState] = useState<EditorState>({ kind: "loading" });

	const load = useCallback(async () => {
		if (!Id.safeParse(workspaceId).success || !Id.safeParse(projectId).success) {
			setState({ kind: "not_found" });
			return;
		}
		setState({ kind: "loading" });
		try {
			const project = await getProject(workspaceId, projectId);
			const projectRef = { workspaceId: project.workspaceId, projectId: project.id, type: project.type };
			if (isCodeProjectType(project.type)) setState({ kind: "code", project });
			else
				setState({
					kind: "canvas",
					options: { project: createProjectBackend(project), projectRef, agentUrl: agentUrlForServerOverride() },
				});
		} catch (err) {
			setState(failure(err));
		}
	}, [workspaceId, projectId]);

	useEffect(() => {
		void load();
	}, [load]);

	// The engine couldn't load the document: replace the dead studio with the error.
	const onStartError = useCallback((err: unknown) => setState(failure(err)), []);

	switch (state.kind) {
		case "loading":
			return <div className="ws-standalone ui" aria-busy="true" />;
		case "canvas":
			return (
				<Studio options={state.options} onStartError={onStartError}>
					<EditorPalette workspaceId={workspaceId} projectId={projectId} />
					<PendingPrompt projectId={projectId} />
				</Studio>
			);
		case "code":
			return <WebsiteEditor project={state.project} onStartError={onStartError} />;
		case "not_found":
			return (
				<div className="ws-standalone ui">
					<section className="ws-state" data-testid="project-not-found" aria-labelledby="ws-404-title">
						<h1 id="ws-404-title" className="ws-state-title">
							This project doesn&apos;t exist
						</h1>
						<p className="ws-state-body">
							It may have been deleted or renamed on disk. Deleted projects stay in their workspace&apos;s .trash folder.
						</p>
						<div className="ws-state-actions">
							<a className="vm-btn is-primary" href="/">
								Go to Home
							</a>
						</div>
					</section>
				</div>
			);
		case "offline":
			return (
				<div className="ws-standalone ui">
					<OfflineState onRetry={load} homeLink />
				</div>
			);
		case "error":
			return (
				<div className="ws-standalone ui">
					<ErrorState title="Couldn't open this project" message={state.message} onRetry={() => window.location.reload()} />
				</div>
			);
	}
}

/** Ctrl+K in the editor: projects of this workspace, navigation and the editor's own actions. */
function EditorPalette({ workspaceId, projectId }: { workspaceId: string; projectId: string }) {
	const studio = useStudio();
	const ui = useStudioUi();
	const { openSettings, openOnboarding } = ui;
	const [open, setOpen] = useState(false);
	const toggle = useCallback(() => setOpen((v) => !v), []);
	const close = useCallback(() => setOpen(false), []);
	useCommandPaletteShortcut(toggle);

	const actions = useMemo<PaletteAction[]>(
		() => [
			{ id: "new-design", label: "New design", keywords: "create project canvas", run: () => leaveEditor(studio, "/?new=1") },
			{ id: "home", label: "Go to Home", keywords: "start", run: () => leaveEditor(studio, "/") },
			{ id: "projects", label: "All projects", keywords: "list browse", run: () => leaveEditor(studio, "/projects") },
			{ id: "agent-settings", label: "Agent settings", keywords: "model key claude", run: openSettings },
			{ id: "run-setup", label: "Run setup again", keywords: "onboarding brand", run: openOnboarding },
		],
		[studio, openSettings, openOnboarding],
	);

	const switchWorkspace = useCallback(
		async (id: string) => {
			await openWorkspace(id);
			leaveEditor(studio, "/");
		},
		[studio],
	);

	return (
		<AnimatePresence>
			{open && !ui.onboardingOpen && !ui.settingsOpen && (
				<CommandPalette
					key="palette"
					workspaceId={workspaceId}
					currentProjectId={projectId}
					actions={actions}
					onSwitchWorkspace={switchWorkspace}
					onClose={close}
				/>
			)}
		</AnimatePresence>
	);
}
