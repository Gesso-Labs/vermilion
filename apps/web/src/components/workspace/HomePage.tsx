"use client";

import type { CreateProject } from "@design-studio/workspace";
import Image from "next/image";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { lastActive, projectHref } from "@/lib/api";
import { greeting } from "@/lib/time";
import { FORMAT_GROUPS, FORMATS, type Format } from "../onboarding/formats";
import { focusRoving, rovingIndex } from "../ui/modal";
import { LegacyImportCard } from "./LegacyImport";
import { MenuButton, type MenuEntry } from "./Menu";
import { appChoiceId, websiteChoiceId } from "./NewDesignDialog";
import { queuePrompt } from "./PendingPrompt";
import { ProjectCard } from "./ProjectCard";
import { Showcase } from "./Showcase";
import { EmptyCollage } from "./visuals/EmptyArt";
import { APP_TEMPLATES, AppPreview, FormatPreview, WEBSITE_TEMPLATES, WebsitePreview } from "./visuals/FormatPreview";
import { sizeDetail, TileBody } from "./visuals/Tile";
import { errorMessage, useWorkspace } from "./WorkspaceContext";

const RECENT_COUNT = 8;
const byId = (ids: string[]) => ids.flatMap((id) => FORMATS.filter((f) => f.id === id));

/** Popular formats on Home, grouped like the New design dialog (which has them all, plus custom sizes). */
const STARTER_GROUPS = [
	{ group: "social", formats: byId(["instagram-post", "story", "youtube-thumbnail"]) },
	{ group: "marketing", formats: byId(["ad-banner"]) },
	{ group: "print", formats: byId(["slide", "poster"]) },
].map(({ group, formats }) => ({ name: FORMAT_GROUPS.find((g) => g.id === group)?.name ?? group, formats }));
const MORE_PREVIEWS = byId(["square", "business-card", "app-screen"]);

/** Format chips of the prompt box, after Website and Web app; the rest is one menu away. */
const PROMPT_FORMATS = byId(["instagram-post", "story", "square", "youtube-thumbnail", "slide", "poster"]);

/** What the prompt box makes: a website or web app (real code, built by the agent) or a canvas design in a format. */
interface PromptKind {
	id: string;
	name: string;
	/** The chip's tooltip. */
	title: string;
	/** "a website", used in the placeholder. */
	noun: string;
	suggestions: readonly string[];
	/** Canvas designs: the artboard's format. */
	format: Format | null;
	project(name: string): CreateProject;
}

const CODE_KINDS: readonly PromptKind[] = [
	{
		id: "website",
		name: "Website",
		title: "A real Next.js site your agent builds, previewed live",
		noun: "a website",
		suggestions: [
			"A landing page for a ceramics studio with a gallery and a booking form",
			"A portfolio for a product designer with three case studies",
			"A launch page for a note-taking app with pricing and an FAQ",
		],
		format: null,
		project: (name) => ({ name, type: "website", template: "blank" }),
	},
	{
		id: "app",
		name: "Web app",
		title: "A working app with screens, navigation and local data",
		noun: "a web app",
		suggestions: [
			"A habit tracker with streaks and a weekly overview",
			"An inventory dashboard for a small coffee roaster",
			"A CRM for a freelance studio: clients, projects and invoices",
		],
		format: null,
		project: (name) => ({ name, type: "app", template: "dashboard" }),
	},
];

const formatKind = (format: Format): PromptKind => ({
	id: format.id,
	name: format.name,
	title: `${format.width} × ${format.height}`,
	noun: format.noun,
	suggestions: format.suggestions,
	format,
	project: (name) => ({ name, type: "canvas", size: { width: format.width, height: format.height } }),
});
const PROMPT_KINDS: readonly PromptKind[] = [...CODE_KINDS, ...PROMPT_FORMATS.map(formatKind)];

/** Glyph of the Website and Web app chips: a small browser window. */
function WindowGlyph() {
	return (
		<span className="ws-chip-glyph" data-window="" aria-hidden="true">
			<span />
		</span>
	);
}

/** Designs made in Vermilion (docs/screenshots, resized into public/examples). */
const EXAMPLES = [
	{ file: "01-nike-react-gato", width: 480, height: 600, title: "Product launch", formatId: "instagram-post" },
	{ file: "03-tnf-nuptse-story", width: 480, height: 853, title: "Story ad", formatId: "story" },
	{ file: "02-adidas-samba-og", width: 480, height: 480, title: "Feed post", formatId: "square" },
	{ file: "04-new-balance-990v6", width: 480, height: 600, title: "Editorial", formatId: "instagram-post" },
	{ file: "05-salomon-xt6", width: 480, height: 600, title: "Campaign", formatId: "instagram-post" },
];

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
				<button type="button" className="vm-btn" onClick={() => openDialog({ kind: "new-design", formatId: null })}>
					New design
				</button>
			</header>

			<PromptBox />

			{projects.length === 0 && <LegacyImportCard />}

			<section className="ws-section" aria-labelledby="ws-start-title">
				<h2 id="ws-start-title" className="ws-section-title">
					Start something new
				</h2>
				<div className="ws-starter-groups">
					{STARTER_GROUPS.map(({ name, formats }) => (
						<div key={name} className="ws-starter-group" style={{ flex: `${formats.length} 1 ${formats.length * 120}px` }}>
							<h3 className="ws-group-label">{name}</h3>
							<div className="ws-starter-row" style={{ gridTemplateColumns: `repeat(${formats.length}, minmax(0, 1fr))` }}>
								{formats.map((f) => (
									<button
										key={f.id}
										type="button"
										className="vx-card"
										data-format={f.id}
										onClick={() => openDialog({ kind: "new-design", formatId: f.id })}
									>
										<TileBody
											art={<FormatPreview formatId={f.id} width={f.width} height={f.height} wellAspect={1.1} />}
											name={f.name}
											detail={sizeDetail(f)}
										/>
									</button>
								))}
							</div>
						</div>
					))}
					<div className="ws-starter-group" style={{ flex: "1 1 120px", maxWidth: 220 }}>
						<h3 className="ws-group-label">All formats</h3>
						<div className="ws-starter-row">
							<button type="button" className="vx-card" onClick={() => openDialog({ kind: "new-design", formatId: null })}>
								<TileBody
									art={
										<span className="vx-mosaic">
											{MORE_PREVIEWS.map((f) => (
												<span key={f.id} className="vx-mosaic-cell" data-format={f.id}>
													<FormatPreview formatId={f.id} width={f.width} height={f.height} wellAspect={f.width / f.height} />
												</span>
											))}
										</span>
									}
									name="More formats"
									detail={`${FORMATS.length} sizes, or custom`}
								/>
							</button>
						</div>
					</div>
				</div>
			</section>

			<section className="ws-section" aria-labelledby="ws-web-title">
				<div className="ws-section-head">
					<h2 id="ws-web-title" className="ws-section-title">
						Websites and web apps
					</h2>
					<span className="ws-section-note">Real Next.js and Tailwind CSS projects your agent builds, previewed live</span>
				</div>
				<div className="ws-starter-groups">
					<div className="ws-starter-group" style={{ flex: "1 1 240px" }}>
						<h3 className="ws-group-label">Website</h3>
						<div className="ws-web-row">
							{WEBSITE_TEMPLATES.map((t) => (
								<button
									key={t.template}
									type="button"
									className="vx-card"
									data-wide=""
									data-template={t.template}
									onClick={() => openDialog({ kind: "new-design", formatId: websiteChoiceId(t.template) })}
								>
									<TileBody art={<WebsitePreview template={t.template} wellAspect={1.6} />} name={t.name} detail={t.description} />
								</button>
							))}
						</div>
					</div>
					<div className="ws-starter-group" style={{ flex: "1 1 240px" }}>
						<h3 className="ws-group-label">Web app</h3>
						<div className="ws-web-row">
							{APP_TEMPLATES.map((t) => (
								<button
									key={t.template}
									type="button"
									className="vx-card"
									data-wide=""
									data-template={t.template}
									onClick={() => openDialog({ kind: "new-design", formatId: appChoiceId(t.template) })}
								>
									<TileBody art={<AppPreview template={t.template} wellAspect={1.6} />} name={t.name} detail={t.description} />
								</button>
							))}
						</div>
					</div>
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
						<EmptyCollage />
						<div className="ws-empty-text">
							<p className="ws-empty-title">No projects yet</p>
							<p className="vm-hint">
								Describe one above or pick a format. Every project is a folder in{" "}
								<span className="ws-path">{workspace?.path ?? "your workspace"}</span>.
							</p>
						</div>
					</div>
				)}
			</section>

			<section className="ws-section sc-section" aria-labelledby="ws-examples-title">
				<div className="ws-section-head">
					<h2 id="ws-examples-title" className="ws-section-title">
						Made with Vermilion
					</h2>
					<span className="ws-section-note">Built by an agent, refined in the studio</span>
				</div>
				<div className="ws-starter-group">
					<h3 className="ws-group-label">Websites</h3>
					<Showcase />
				</div>
				<div className="ws-starter-group">
					<h3 className="ws-group-label">Designs</h3>
					<div className="ws-examples">
						{EXAMPLES.map((ex) => {
							const format = FORMATS.find((f) => f.id === ex.formatId);
							return (
								<button
									key={ex.file}
									type="button"
									className="ws-example"
									style={{ flexGrow: ex.width / ex.height }}
									aria-label={`${ex.title}: start ${format?.noun ?? "a design"} like this`}
									onClick={() => openDialog({ kind: "new-design", formatId: ex.formatId })}
								>
									<Image
										className="ws-example-img"
										src={`/examples/${ex.file}.webp`}
										alt=""
										width={ex.width}
										height={ex.height}
										unoptimized
									/>
									<span className="ws-example-meta" aria-hidden="true">
										<span>{ex.title}</span>
										<span className="ws-example-format">{format?.name}</span>
									</span>
								</button>
							);
						})}
					</div>
				</div>
			</section>
		</div>
	);
}

/** "My first five words" from a prompt, as a project name. */
function nameFromPrompt(prompt: string): string {
	const words = prompt
		.trim()
		.split(/\s+/)
		.slice(0, 5)
		.join(" ")
		.replace(/[\s.,;:!?…-]+$/u, "");
	return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 120) || "Untitled design";
}

/** Glyph of a format chip: the artboard outline at its aspect ratio. */
function AspectGlyph({ format }: { format: Format }) {
	const s = 12 / Math.max(format.width, format.height);
	return (
		<span className="ws-chip-glyph" aria-hidden="true">
			<span style={{ width: Math.max(3, format.width * s), height: Math.max(3, format.height * s) }} />
		</span>
	);
}

/**
 * "What do you want to make?": a prompt and what to make of it (a website by default). Creates the project and opens
 * it with the prompt queued, so the agent starts building as soon as the editor is up.
 */
function PromptBox() {
	const { createProject } = useWorkspace();
	const inputId = useId();
	const chipsId = useId();
	const inputRef = useRef<HTMLTextAreaElement>(null);
	const chipsRef = useRef<HTMLDivElement>(null);
	const [text, setText] = useState("");
	const [kindId, setKindId] = useState(PROMPT_KINDS[0].id);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// Ready to type on arrival (not on phones, where focusing opens the keyboard over the page).
	useEffect(() => {
		if (window.innerWidth > 720 && (document.activeElement === null || document.activeElement === document.body)) inputRef.current?.focus();
	}, []);

	// A format picked from "More…" joins the chip row while it is the choice.
	const extra = PROMPT_KINDS.some((k) => k.id === kindId) ? undefined : FORMATS.find((f) => f.id === kindId);
	const chips = extra ? [...PROMPT_KINDS, formatKind(extra)] : PROMPT_KINDS;
	const kind = chips.find((k) => k.id === kindId) ?? PROMPT_KINDS[0];
	const prompt = text.trim();

	const create = async () => {
		if (!prompt || busy) return;
		setBusy(true);
		setError(null);
		try {
			const project = await createProject(kind.project(nameFromPrompt(prompt)));
			queuePrompt({ projectId: project.id, prompt });
			window.location.assign(projectHref(project));
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	const onChipKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
		const next = rovingIndex(e, index, chips.length);
		if (next === null) return;
		e.preventDefault();
		setKindId(chips[next].id);
		focusRoving(chipsRef.current, next);
	};

	const more: MenuEntry[] = FORMAT_GROUPS.flatMap((g): MenuEntry[] => [
		{ kind: "label", label: g.name },
		...FORMATS.filter((f) => f.group === g.id).map(
			(f): MenuEntry => ({
				kind: "item",
				id: f.id,
				label: f.name,
				title: `${f.width} × ${f.height}`,
				checked: f.id === kindId,
				onSelect: () => setKindId(f.id),
			}),
		),
	]);

	return (
		<section className="ws-prompt" aria-labelledby={inputId} data-busy={busy ? "" : undefined}>
			<form
				className="ws-prompt-box"
				onSubmit={(e) => {
					e.preventDefault();
					void create();
				}}
			>
				<label htmlFor={inputId} className="ws-prompt-label">
					What do you want to make?
				</label>
				<textarea
					id={inputId}
					ref={inputRef}
					className="ws-prompt-input"
					rows={2}
					value={text}
					placeholder={`Describe ${kind.noun}, e.g. ${kind.suggestions[0].charAt(0).toLowerCase()}${kind.suggestions[0].slice(1)}`}
					maxLength={4000}
					disabled={busy}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
							e.preventDefault();
							void create();
						}
					}}
					data-testid="home-prompt"
				/>
				<div className="ws-prompt-foot">
					<span id={chipsId} className="vm-sr-only">
						What to make
					</span>
					<div ref={chipsRef} role="radiogroup" aria-labelledby={chipsId} className="ws-chips">
						{chips.map((k, i) => (
							// biome-ignore lint/a11y/useSemanticElements: chips; buttons with roving focus read and style better than radio inputs.
							<button
								key={k.id}
								type="button"
								role="radio"
								aria-checked={k.id === kindId}
								tabIndex={k.id === kindId ? 0 : -1}
								data-roving=""
								data-kind={k.id}
								className="ws-chip"
								title={k.title}
								onClick={() => setKindId(k.id)}
								onKeyDown={(e) => onChipKey(e, i)}
							>
								{k.format ? <AspectGlyph format={k.format} /> : <WindowGlyph />}
								{k.name}
							</button>
						))}
						<MenuButton label="More formats" className="ws-chip" entries={more}>
							More…
						</MenuButton>
					</div>
					<div className="ws-prompt-actions">
						<span className="ws-prompt-hint" aria-hidden="true">
							<kbd className="ws-kbd">Enter</kbd> to create
						</span>
						<button type="submit" className="vm-btn is-primary" disabled={!prompt || busy}>
							{busy ? "Creating…" : kind.format ? "Create" : "Build it"}
						</button>
					</div>
				</div>
			</form>
			<div className="ws-prompt-ideas">
				<span className="ws-prompt-ideas-label">Try</span>
				{kind.suggestions.slice(0, 3).map((s) => (
					<button
						key={s}
						type="button"
						className="ws-idea"
						onClick={() => {
							setText(s);
							inputRef.current?.focus();
						}}
					>
						{s}
					</button>
				))}
			</div>
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</section>
	);
}
