"use client";

import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { VermilionMark } from "../brand/VermilionMark";
import { CloseIcon } from "../ui/icons";
import { CommandPalette, type PaletteAction, useCommandPaletteShortcut } from "./CommandPalette";
import { ConfirmDeleteDialog, NameDialog } from "./NameDialog";
import { NewDesignDialog } from "./NewDesignDialog";
import { Sidebar } from "./Sidebar";
import { ErrorState, OfflineState } from "./StateViews";
import { useWorkspace, WorkspaceProvider } from "./WorkspaceContext";
import "../agent/agent.css";
import "./workspace.css";

/** The workspace app around Home and All projects: sidebar, page content, dialogs and the command palette. */
export function WorkspaceShell({ children }: { children: ReactNode }) {
	return (
		<WorkspaceProvider>
			<ShellFrame>{children}</ShellFrame>
		</WorkspaceProvider>
	);
}

function ShellFrame({ children }: { children: ReactNode }) {
	const { load, reload, dialog, openDialog, closeDialog } = useWorkspace();

	// "New design" from the editor's palette lands here as /?new=1.
	useEffect(() => {
		const url = new URL(window.location.href);
		if (!url.searchParams.has("new")) return;
		url.searchParams.delete("new");
		window.history.replaceState(null, "", url);
		openDialog({ kind: "new-design", formatId: null });
	}, [openDialog]);

	const togglePalette = useCallback(() => {
		if (dialog?.kind === "palette") closeDialog();
		else openDialog({ kind: "palette" });
	}, [dialog, openDialog, closeDialog]);
	useCommandPaletteShortcut(togglePalette);

	let content: ReactNode;
	if (load.state === "offline") content = <OfflineState onRetry={reload} />;
	else if (load.state === "error")
		content = <ErrorState title="Couldn't load your workspace" message={load.message} onRetry={() => void reload()} />;
	else if (load.state === "loading") content = <div className="ws-page" aria-busy="true" />;
	else content = children;

	// Phones: the sidebar is a drawer behind a menu button; it closes on navigation.
	const [navOpen, setNavOpen] = useState(false);
	const pathname = usePathname();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `pathname` is the trigger (a page change closes it).
	useEffect(() => setNavOpen(false), [pathname]);

	return (
		<>
			<div className="ws-shell ui" data-nav-open={navOpen ? "" : undefined}>
				<header className="ws-mobilebar">
					<button
						type="button"
						className="vm-icon-btn ws-menu-btn"
						aria-label={navOpen ? "Close the menu" : "Open the menu"}
						aria-expanded={navOpen}
						onClick={() => setNavOpen((v) => !v)}
					>
						<span className="ws-menu-icon" aria-hidden="true" />
					</button>
					<VermilionMark className="brand-mark" size={18} tone="mono" />
					<span className="ws-mobilebar-name">Vermilion</span>
				</header>
				<Sidebar />
				<button type="button" className="ws-scrim" aria-label="Close the menu" tabIndex={-1} onClick={() => setNavOpen(false)} />
				<main className="ws-main">{content}</main>
			</div>
			<ShellLayers />
		</>
	);
}

/** The open dialog (one at a time), outside `.ws-shell` so the page behind it can go inert. */
function ShellLayers() {
	const router = useRouter();
	const ws = useWorkspace();
	const { dialog, closeDialog, openDialog, notice, notify } = ws;

	const actions = useMemo<PaletteAction[]>(
		() => [
			{
				id: "new-design",
				label: "New design",
				keywords: "create project canvas",
				run: () => openDialog({ kind: "new-design", formatId: null }),
			},
			{ id: "home", label: "Go to Home", keywords: "start", run: () => router.push("/") },
			{ id: "projects", label: "All projects", keywords: "list browse", run: () => router.push("/projects") },
			{ id: "new-workspace", label: "New workspace…", keywords: "create folder", run: () => openDialog({ kind: "new-workspace" }) },
		],
		[openDialog, router],
	);

	useEffect(() => {
		if (!notice) return;
		const timer = window.setTimeout(() => notify(null), 6000);
		return () => window.clearTimeout(timer);
	}, [notice, notify]);

	return (
		<>
			<AnimatePresence>
				{dialog?.kind === "palette" && (
					<CommandPalette
						key="palette"
						workspaceId={ws.workspace?.id ?? null}
						actions={actions}
						onSwitchWorkspace={ws.switchWorkspace}
						onClose={closeDialog}
					/>
				)}
				{dialog?.kind === "new-design" && (
					<NewDesignDialog
						key="new-design"
						formatId={dialog.formatId}
						prompt={dialog.prompt}
						onCreate={ws.createProject}
						onClose={closeDialog}
					/>
				)}
				{dialog?.kind === "rename-project" && (
					<NameDialog
						key="rename-project"
						title="Rename project"
						label="Name"
						initial={dialog.project.name}
						submitLabel="Rename"
						testId="rename-project"
						onSubmit={(name) => ws.renameProject(dialog.project, name)}
						onClose={closeDialog}
					/>
				)}
				{dialog?.kind === "delete-project" && (
					<ConfirmDeleteDialog
						key="delete-project"
						name={dialog.project.name}
						onConfirm={() => ws.deleteProject(dialog.project)}
						onClose={closeDialog}
					/>
				)}
				{dialog?.kind === "new-workspace" && (
					<NameDialog
						key="new-workspace"
						title="New workspace"
						label="Name"
						initial=""
						submitLabel="Create workspace"
						testId="new-workspace"
						onSubmit={ws.createWorkspace}
						onClose={closeDialog}
					/>
				)}
				{dialog?.kind === "rename-workspace" && (
					<NameDialog
						key="rename-workspace"
						title="Rename workspace"
						label="Name"
						initial={dialog.workspace.name}
						submitLabel="Rename"
						testId="rename-workspace"
						onSubmit={(name) => ws.renameWorkspace(dialog.workspace.id, name)}
						onClose={closeDialog}
					/>
				)}
			</AnimatePresence>
			<AnimatePresence>
				{notice && (
					<motion.div
						className="ws-notice ui"
						role="status"
						initial={{ opacity: 0, y: 6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
					>
						<span>{notice}</span>
						<button type="button" className="vm-icon-btn" aria-label="Dismiss" onClick={() => notify(null)}>
							<CloseIcon size={14} />
						</button>
					</motion.div>
				)}
			</AnimatePresence>
		</>
	);
}
