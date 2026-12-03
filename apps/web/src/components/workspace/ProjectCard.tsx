"use client";

import type { Project } from "@design-studio/workspace";
import { useState } from "react";
import { projectHref, thumbnailUrl } from "@/lib/api";
import { timeAgo } from "@/lib/time";
import { MoreIcon } from "../ui/icons";
import { MenuButton, type MenuEntry } from "./Menu";
import { errorMessage, useWorkspace } from "./WorkspaceContext";

/** The neutral well with the project's thumbnail (or its artboard outline) at its true aspect ratio. */
export function ProjectThumb({ project, compact = false }: { project: Project; compact?: boolean }) {
	const src = thumbnailUrl(project);
	const [failed, setFailed] = useState<string | null>(null);
	const aspect = project.size ? project.size.width / project.size.height : 4 / 3;
	// Fill the well's width (wide artboards) or height (tall ones); the other side follows the aspect ratio.
	const fit = aspect >= 4 / 3 ? { aspectRatio: aspect, width: "100%" } : { aspectRatio: aspect, height: "100%" };
	return (
		<span className="ws-thumb" data-compact={compact ? "" : undefined} aria-hidden="true">
			{src && failed !== src ? (
				// biome-ignore lint/performance/noImgElement: thumbnails come from the local server, not Next's image pipeline.
				<img
					className="ws-thumb-img"
					src={src}
					alt=""
					crossOrigin="anonymous"
					loading="lazy"
					decoding="async"
					draggable={false}
					style={fit}
					onError={() => setFailed(src)}
				/>
			) : (
				<span className="ws-thumb-shape" style={fit} />
			)}
		</span>
	);
}

/** Open, Rename, Duplicate, Delete: the per-project menu of cards and rows. */
function useProjectMenu(project: Project): MenuEntry[] {
	const { openDialog, duplicateProject, notify } = useWorkspace();
	return [
		{ kind: "item", label: "Open", onSelect: () => window.location.assign(projectHref(project)) },
		{ kind: "item", label: "Rename…", onSelect: () => openDialog({ kind: "rename-project", project }) },
		{
			kind: "item",
			label: "Duplicate",
			onSelect: () => {
				duplicateProject(project).catch((err: unknown) => notify(`Couldn't duplicate “${project.name}”: ${errorMessage(err)}`));
			},
		},
		{ kind: "separator", id: "before-delete" },
		{ kind: "item", label: "Delete…", danger: true, onSelect: () => openDialog({ kind: "delete-project", project }) },
	];
}

const sizeLabel = (project: Project) => (project.size ? `${project.size.width} × ${project.size.height}` : "Canvas");

export function ProjectCard({ project }: { project: Project }) {
	const entries = useProjectMenu(project);
	return (
		<article className="ws-card" data-testid="project-card" data-project={project.id}>
			<a className="ws-card-link" href={projectHref(project)}>
				<ProjectThumb project={project} />
				<span className="ws-card-meta">
					<span className="ws-card-name vm-ellipsis">{project.name}</span>
					<span className="ws-card-time">Edited {timeAgo(project.updatedAt)}</span>
				</span>
			</a>
			<MenuButton label={`Actions for ${project.name}`} className="ws-card-more" align="end" entries={entries}>
				<MoreIcon size={16} />
			</MenuButton>
		</article>
	);
}

export function ProjectRow({ project }: { project: Project }) {
	const entries = useProjectMenu(project);
	return (
		<li className="ws-row" data-testid="project-row" data-project={project.id}>
			<a className="ws-row-link" href={projectHref(project)}>
				<ProjectThumb project={project} compact />
				<span className="ws-row-name vm-ellipsis">{project.name}</span>
				<span className="ws-row-size">{sizeLabel(project)}</span>
				<span className="ws-row-time">{timeAgo(project.updatedAt)}</span>
			</a>
			<MenuButton label={`Actions for ${project.name}`} className="ws-card-more" align="end" entries={entries}>
				<MoreIcon size={16} />
			</MenuButton>
		</li>
	);
}
