"use client";

import type { Project } from "@design-studio/workspace";
import { type ReactNode, useState } from "react";
import { projectHref, thumbnailUrl } from "@/lib/api";
import { timeAgo } from "@/lib/time";
import { MoreIcon } from "../ui/icons";
import { MenuButton, type MenuEntry } from "./Menu";
import { errorMessage, projectKey, useWorkspace } from "./WorkspaceContext";

/** "Building…" on a project the agent is working in: a spinner and the word, over the thumbnail or after a name. */
export function BuildingBadge({ compact = false }: { compact?: boolean }) {
	return (
		<span className="ws-building" data-compact={compact ? "" : undefined} data-testid="project-building">
			<span className="ws-building-spinner" aria-hidden="true" />
			Building…
		</span>
	);
}

/** Whether the agent is building in this project now (from the server's status). */
export function useBuilding(project: Project): boolean {
	return useWorkspace().building.has(projectKey(project));
}

/** The neutral well with the project's thumbnail (or its artboard outline) at its true aspect ratio. */
export function ProjectThumb({ project, compact = false }: { project: Project; compact?: boolean }) {
	const src = thumbnailUrl(project);
	const [failed, setFailed] = useState<string | null>(null);
	const aspect = project.size ? project.size.width / project.size.height : project.type === "canvas" ? 4 / 3 : 16 / 10;
	// Fill the well's width (wide artboards) or height (tall ones); the other side follows the aspect ratio.
	const fit = aspect >= 4 / 3 ? { aspectRatio: aspect, width: "100%" } : { aspectRatio: aspect, height: "100%" };
	let content: ReactNode;
	if (src && failed !== src) {
		content = (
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
		);
	} else if (project.type === "canvas") {
		content = <span className="ws-thumb-shape" style={fit} />;
	} else {
		// No picture of the site yet (the server renders one once its dev server runs): say so instead of faking a page.
		content = compact ? <span className="ws-thumb-shape" style={fit} /> : <span className="ws-thumb-empty">No preview yet</span>;
	}
	return (
		<span className="ws-thumb" data-compact={compact ? "" : undefined} aria-hidden="true">
			{content}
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

const TYPE_LABEL: Record<Project["type"], string> = { canvas: "Canvas", website: "Website", app: "Web app" };
const sizeLabel = (project: Project) => (project.size ? `${project.size.width} × ${project.size.height}` : "Responsive");

export function ProjectCard({ project }: { project: Project }) {
	const entries = useProjectMenu(project);
	const building = useBuilding(project);
	return (
		<article
			className="ws-card"
			data-testid="project-card"
			data-project={project.id}
			data-type={project.type}
			data-building={building ? "" : undefined}
		>
			<a className="ws-card-link" href={projectHref(project)}>
				<span className="ws-card-well">
					<ProjectThumb project={project} />
					<span className="ws-type-tag">{TYPE_LABEL[project.type]}</span>
					{building && <BuildingBadge />}
				</span>
				<span className="ws-card-meta">
					<span className="ws-card-name vm-ellipsis">{project.name}</span>
					<span className="ws-card-detail">
						<span className="ws-card-size">{sizeLabel(project)}</span>
						<span aria-hidden="true">·</span>
						<span className="vm-ellipsis">{building ? "The agent is working on it" : `Edited ${timeAgo(project.updatedAt)}`}</span>
					</span>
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
	const building = useBuilding(project);
	return (
		<li className="ws-row" data-testid="project-row" data-project={project.id} data-type={project.type}>
			<a className="ws-row-link" href={projectHref(project)}>
				<ProjectThumb project={project} compact />
				<span className="ws-row-name">
					<span className="vm-ellipsis">{project.name}</span>
					{building && <BuildingBadge compact />}
				</span>
				<span className="ws-row-type">{TYPE_LABEL[project.type]}</span>
				<span className="ws-row-size">{sizeLabel(project)}</span>
				<span className="ws-row-time">{building ? "Now" : timeAgo(project.updatedAt)}</span>
			</a>
			<MenuButton label={`Actions for ${project.name}`} className="ws-card-more" align="end" entries={entries}>
				<MoreIcon size={16} />
			</MenuButton>
		</li>
	);
}
