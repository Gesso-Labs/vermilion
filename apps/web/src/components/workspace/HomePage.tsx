"use client";

import Link from "next/link";
import { lastActive } from "@/lib/api";
import { greeting } from "@/lib/time";
import { FORMATS } from "../onboarding/formats";
import { LegacyImportCard } from "./LegacyImport";
import { ProjectCard } from "./ProjectCard";
import { useWorkspace } from "./WorkspaceContext";

/** Formats offered as one-click starts on Home (the dialog has them all, plus custom sizes). */
const STARTERS = ["instagram-post", "story", "slide", "poster", "web-hero", "app-screen"].flatMap((id) =>
	FORMATS.filter((f) => f.id === id),
);

const RECENT_COUNT = 8;

export function HomePage() {
	const { workspace, projects, openDialog } = useWorkspace();
	const recent = [...projects].sort((a, b) => lastActive(b) - lastActive(a)).slice(0, RECENT_COUNT);

	return (
		<div className="ws-page" data-testid="home">
			<header className="ws-page-head">
				<div className="ws-page-heading">
					<h1 className="ws-title">{greeting()}</h1>
					{workspace && (
						<p className="ws-subtitle">
							{workspace.name} <span className="ws-path">{workspace.path}</span>
						</p>
					)}
				</div>
				<button type="button" className="vm-btn is-primary" onClick={() => openDialog({ kind: "new-design", formatId: null })}>
					New design
				</button>
			</header>

			{projects.length === 0 && <LegacyImportCard />}

			<section className="ws-section" aria-labelledby="ws-start-title">
				<h2 id="ws-start-title" className="ws-section-title">
					Start something new
				</h2>
				<div className="ws-starters">
					{STARTERS.map((format) => {
						const scale = 40 / Math.max(format.width, format.height);
						return (
							<button
								key={format.id}
								type="button"
								className="ws-starter"
								onClick={() => openDialog({ kind: "new-design", formatId: format.id })}
							>
								<span className="ws-starter-well" aria-hidden="true">
									<span className="ws-starter-shape" style={{ width: format.width * scale, height: format.height * scale }} />
								</span>
								<span className="ws-starter-name">{format.name}</span>
								<span className="ws-starter-size">{format.note ?? `${format.width} × ${format.height}`}</span>
							</button>
						);
					})}
				</div>
			</section>

			<section className="ws-section" aria-labelledby="ws-recent-title">
				<div className="ws-section-head">
					<h2 id="ws-recent-title" className="ws-section-title">
						Recent projects
					</h2>
					{projects.length > RECENT_COUNT && (
						<Link href="/projects" className="ws-section-link">
							View all {projects.length}
						</Link>
					)}
				</div>
				{recent.length > 0 ? (
					<div className="ws-grid">
						{recent.map((project) => (
							<ProjectCard key={project.id} project={project} />
						))}
					</div>
				) : (
					<div className="ws-empty" data-testid="home-empty">
						<p className="ws-empty-title">No projects yet</p>
						<p className="vm-hint">
							Start from a format above. Every project is a folder in <span className="ws-path">{workspace?.path ?? "your workspace"}</span>
							.
						</p>
					</div>
				)}
			</section>
		</div>
	);
}
