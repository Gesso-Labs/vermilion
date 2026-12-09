"use client";

import { useEffect, useId, useState } from "react";
import { ProjectCard, ProjectRow } from "./ProjectCard";
import { Segmented } from "./Segmented";
import { EmptyCollage, EmptyFrames } from "./visuals/EmptyArt";
import { useWorkspace } from "./WorkspaceContext";

type View = "grid" | "list";
type Sort = "edited" | "name";
type TypeFilter = "all" | "canvas" | "website" | "app";

const VIEW_KEY = "vermilion.projectsView";
const VIEWS = [
	{ value: "grid", label: "Grid" },
	{ value: "list", label: "List" },
] as const;
const SORTS = [
	{ value: "edited", label: "Last edited" },
	{ value: "name", label: "Name" },
] as const;
const TYPES = [
	{ value: "all", label: "All" },
	{ value: "canvas", label: "Canvas" },
	{ value: "website", label: "Website" },
	{ value: "app", label: "Web app" },
] as const;

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** Every project of the current workspace: search, sort, grid or list, and the per-project menu. */
export function ProjectsPage() {
	const { workspace, projects, openDialog } = useWorkspace();
	const searchId = useId();
	const [query, setQuery] = useState("");
	const [sort, setSort] = useState<Sort>("edited");
	const [view, setView] = useState<View>("grid");
	const [type, setType] = useState<TypeFilter>("all");

	useEffect(() => {
		try {
			if (window.localStorage.getItem(VIEW_KEY) === "list") setView("list");
		} catch {
			// Storage blocked: grid it is.
		}
	}, []);

	const changeView = (next: View) => {
		setView(next);
		try {
			window.localStorage.setItem(VIEW_KEY, next);
		} catch {
			// Storage blocked: the choice lasts for this page.
		}
	};

	const q = query.trim().toLowerCase();
	const shown = projects
		.filter((p) => (type === "all" || p.type === type) && (!q || p.name.toLowerCase().includes(q)))
		.sort((a, b) => (sort === "name" ? byName.compare(a.name, b.name) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));

	return (
		<div className="ws-page" data-testid="all-projects">
			<header className="ws-page-head">
				<div className="ws-page-heading">
					<h1 className="ws-title">All projects</h1>
					{workspace && (
						<p className="ws-subtitle">
							{projects.length === 1 ? "1 project" : `${projects.length} projects`} in {workspace.name}
						</p>
					)}
				</div>
				<button type="button" className="vm-btn is-primary" onClick={() => openDialog({ kind: "new-design", formatId: null })}>
					New design
				</button>
			</header>

			<div className="ws-toolbar">
				<label htmlFor={searchId} className="vm-sr-only">
					Search projects
				</label>
				<input
					id={searchId}
					type="search"
					className="vm-input ws-search"
					placeholder="Search projects"
					value={query}
					autoComplete="off"
					spellCheck={false}
					onChange={(e) => setQuery(e.target.value)}
				/>
				<div className="ws-toolbar-end">
					<Segmented label="Type" value={type} options={TYPES} onChange={setType} />
					<Segmented label="Sort by" value={sort} options={SORTS} onChange={setSort} />
					<Segmented label="View" value={view} options={VIEWS} onChange={changeView} />
				</div>
			</div>

			{shown.length === 0 ? (
				<div className="ws-empty" data-testid="projects-empty">
					{q || type !== "all" ? <EmptyFrames /> : <EmptyCollage />}
					<div className="ws-empty-text">
						<p className="ws-empty-title">
							{q
								? `No projects match “${query.trim()}”`
								: type !== "all"
									? `No ${TYPES.find((t) => t.value === type)?.label.toLowerCase()} projects yet`
									: "No projects yet"}
						</p>
						<p className="vm-hint">{q ? "Try another name, or clear the search." : "Create one with New design."}</p>
						{(q || type !== "all") && (
							<button
								type="button"
								className="vm-btn ws-empty-action"
								onClick={() => {
									setQuery("");
									setType("all");
								}}
							>
								Show all projects
							</button>
						)}
					</div>
				</div>
			) : view === "grid" ? (
				<div className="ws-grid">
					{shown.map((project) => (
						<ProjectCard key={project.id} project={project} />
					))}
				</div>
			) : (
				<div className="ws-list">
					<div className="ws-list-head" aria-hidden="true">
						<span />
						<span>Name</span>
						<span>Type</span>
						<span>Size</span>
						<span>Edited</span>
					</div>
					<ul className="ws-list-body">
						{shown.map((project) => (
							<ProjectRow key={project.id} project={project} />
						))}
					</ul>
				</div>
			)}
		</div>
	);
}
