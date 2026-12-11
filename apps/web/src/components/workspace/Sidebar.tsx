"use client";

import type { Project } from "@design-studio/workspace";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { projectHref, thumbnailUrl } from "@/lib/api";
import { ChevronDownIcon } from "../ui/icons";
import { MenuButton, type MenuEntry } from "./Menu";
import { PreviewBrowser } from "./PreviewBrowser";
import { BuildingBadge, useBuilding } from "./ProjectCard";
import { useWorkspace } from "./WorkspaceContext";

/** Workspace switcher, navigation, recent projects and the agent status footer. */
export function Sidebar() {
	const pathname = usePathname();
	const { recent, openDialog } = useWorkspace();
	return (
		<nav className="ws-sidebar" aria-label="Workspace">
			<div className="ws-sidebar-top">
				<WorkspaceSwitcher />
				<button
					type="button"
					className="vm-btn ws-new-btn"
					title="New design"
					onClick={() => openDialog({ kind: "new-design", formatId: null })}
				>
					New
				</button>
			</div>
			<div className="ws-nav">
				<Link href="/" className="ws-nav-row" aria-current={pathname === "/" ? "page" : undefined}>
					Home
				</Link>
				<Link href="/projects" className="ws-nav-row" aria-current={pathname === "/projects" ? "page" : undefined}>
					All projects
				</Link>
				<button type="button" className="ws-nav-row" onClick={() => openDialog({ kind: "palette" })}>
					<span>Search</span>
					<kbd className="ws-kbd">Ctrl K</kbd>
				</button>
			</div>
			{recent.length > 0 && (
				<section className="ws-nav-section" aria-labelledby="ws-recent-label">
					<h2 id="ws-recent-label" className="ws-section-label">
						Recent
					</h2>
					<ul className="ws-nav">
						{recent.slice(0, 6).map(({ project, workspaceName }) => (
							<li key={`${project.workspaceId}/${project.id}`}>
								<RecentRow project={project} workspaceName={workspaceName} />
							</li>
						))}
					</ul>
				</section>
			)}
			<AgentStatus />
		</nav>
	);
}

/** A 20px well with the project's thumbnail, or its artboard outline. */
function MiniThumb({ project }: { project: Project }) {
	const src = thumbnailUrl(project);
	const [failed, setFailed] = useState<string | null>(null);
	const size = project.size ?? { width: 16, height: 10 };
	const s = 12 / Math.max(size.width, size.height);
	return (
		<span className="ws-mini-thumb" aria-hidden="true">
			{src && failed !== src ? (
				// biome-ignore lint/performance/noImgElement: thumbnails come from the local server, not Next's image pipeline.
				<img src={src} alt="" crossOrigin="anonymous" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />
			) : (
				<span className="ws-mini-shape" style={{ width: Math.max(4, size.width * s), height: Math.max(4, size.height * s) }} />
			)}
		</span>
	);
}

function WorkspaceSwitcher() {
	const { workspaces, workspace, projects, switchWorkspace, openDialog, notify } = useWorkspace();
	const entries: MenuEntry[] = [
		{ kind: "label", label: "Workspaces" },
		...workspaces.map(
			(w): MenuEntry => ({
				kind: "item",
				id: w.id,
				label: w.name,
				title: w.path,
				checked: w.id === workspace?.id,
				onSelect: () => {
					if (w.id !== workspace?.id) switchWorkspace(w.id).catch(() => notify(`Couldn't open “${w.name}”.`));
				},
			}),
		),
		{ kind: "separator", id: "after-workspaces" },
		{ kind: "item", label: "New workspace…", onSelect: () => openDialog({ kind: "new-workspace" }) },
	];
	if (workspace)
		entries.push({ kind: "item", label: "Rename workspace…", onSelect: () => openDialog({ kind: "rename-workspace", workspace }) });

	const name = workspace?.name ?? "Vermilion";
	return (
		<div className="ws-switcher">
			<MenuButton
				label={workspace ? `Workspace: ${workspace.name}. Switch workspace` : "Switch workspace"}
				className="ws-switcher-btn"
				title={workspace?.path}
				entries={entries}
				testId="workspace-switcher"
			>
				<span className="ws-monogram" aria-hidden="true">
					{[...name.trim()][0]?.toUpperCase() ?? "V"}
				</span>
				<span className="ws-switcher-text">
					<span className="ws-switcher-name vm-ellipsis">{name}</span>
					<span className="ws-switcher-count">{projects.length === 1 ? "1 project" : `${projects.length} projects`}</span>
				</span>
				<ChevronDownIcon size={14} className="ws-switcher-chevron" />
			</MenuButton>
		</div>
	);
}

/** A recent project in the sidebar: thumbnail and name, "Building…" while the agent works in it. */
function RecentRow({ project, workspaceName }: { project: Project; workspaceName: string }) {
	const building = useBuilding(project);
	return (
		<a
			className="ws-nav-row ws-recent-row"
			href={projectHref(project)}
			title={`${project.name} · ${workspaceName}${building ? " · the agent is working on it" : ""}`}
			data-building={building ? "" : undefined}
		>
			<MiniThumb project={project} />
			<span className="vm-ellipsis">{project.name}</span>
			{building && <BuildingBadge compact />}
		</a>
	);
}

/**
 * Notices at the foot of the sidebar: the local server is offline, no agent is set up, or the preview browser is
 * missing (with "Install now"); nothing when all is well.
 */
function AgentStatus() {
	const { status: state, refreshStatus } = useWorkspace();
	if (state.kind === "loading") return null;
	if (state.kind === "ok" && state.status.agent)
		return <PreviewBrowser renderer={state.status.renderer} onChange={refreshStatus} variant="bar" />;
	const [dot, name, detail, tooltip] =
		state.kind === "offline"
			? ["offline", "Server offline", "", "Start Vermilion's local server: bun run dev"]
			: ["idle", "No agent", "Set up in a project", "Choose an agent in a project's agent settings"];

	return (
		<div className="ws-status" data-state={dot} title={tooltip} data-testid="agent-status">
			<span className="vm-badge-dot" aria-hidden="true" />
			<span className="ws-status-text">
				<span className="ws-status-name vm-ellipsis">{name}</span>
				{detail && <span className="ws-status-detail vm-ellipsis">{detail}</span>}
			</span>
			<span className="vm-sr-only">{tooltip}</span>
		</div>
	);
}
