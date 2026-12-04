"use client";

import type { Project, ServerStatus } from "@design-studio/workspace";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getStatus, projectHref, thumbnailUrl } from "@/lib/api";
import { ChevronDownIcon } from "../ui/icons";
import { MenuButton, type MenuEntry } from "./Menu";
import { useWorkspace } from "./WorkspaceContext";

const STATUS_POLL_MS = 10_000;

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
								<a className="ws-nav-row ws-recent-row" href={projectHref(project)} title={`${project.name} · ${workspaceName}`}>
									<MiniThumb project={project} />
									<span className="vm-ellipsis">{project.name}</span>
								</a>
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

type StatusState = { kind: "loading" } | { kind: "offline" } | { kind: "ok"; status: ServerStatus };

/** The agent the local server runs (dot, name, model), refreshed every 10 s while the page is visible. */
function AgentStatus() {
	const [state, setState] = useState<StatusState>({ kind: "loading" });

	useEffect(() => {
		let timer: number | undefined;
		let alive = true;
		const poll = async () => {
			window.clearTimeout(timer);
			try {
				const status = await getStatus();
				if (alive) setState({ kind: "ok", status });
			} catch {
				if (alive) setState({ kind: "offline" });
			}
			if (alive && document.visibilityState === "visible") timer = window.setTimeout(poll, STATUS_POLL_MS);
		};
		const onVisible = () => {
			if (document.visibilityState === "visible") void poll();
			else window.clearTimeout(timer);
		};
		void poll();
		document.addEventListener("visibilitychange", onVisible);
		return () => {
			alive = false;
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, []);

	let dot: string;
	let name: string;
	let detail: string;
	let tooltip: string;
	if (state.kind === "loading") {
		[dot, name, detail, tooltip] = ["connecting", "Agent", "Connecting…", "Connecting to Vermilion's local server"];
	} else if (state.kind === "offline") {
		[dot, name, detail, tooltip] = ["offline", "Server offline", "", "Start Vermilion's local server: bun run dev"];
	} else if (!state.status.agent) {
		[dot, name, detail, tooltip] = ["idle", "No agent", "Set up in a project", "Choose an agent in a project's agent settings"];
	} else {
		const { agent, model, busy, harness } = state.status;
		[dot, name, detail] = [busy ? "busy" : "online", agent.name, model ?? ""];
		tooltip = [harness || agent.name, model, busy ? "working" : "ready"].filter(Boolean).join(" · ");
	}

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
