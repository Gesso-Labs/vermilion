"use client";

import type { AppTemplate, CreateProject, Project, WebsiteTemplate } from "@design-studio/workspace";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { projectHref } from "@/lib/api";
import { CUSTOM_FORMAT_ID, CUSTOM_MAX, CUSTOM_MIN, FORMAT_GROUPS, FORMATS, parseDimension, resolveFormat } from "../onboarding/formats";
import { focusOnMount } from "../ui/modal";
import { Dialog } from "./Dialog";
import { queuePrompt } from "./PendingPrompt";
import { APP_TEMPLATES, AppPreview, FormatPreview, WEBSITE_TEMPLATES, WebsitePreview } from "./visuals/FormatPreview";
import { sizeDetail, TileBody } from "./visuals/Tile";
import { errorMessage } from "./WorkspaceContext";

interface NewDesignDialogProps {
	/** Preselected choice: a format id, "custom", `website-<template>` or `app-<template>` (Home shortcuts); else the first format. */
	formatId: string | null;
	/** Prefilled first prompt (websites and web apps), e.g. from a showcase project. */
	prompt?: string;
	onCreate(body: CreateProject): Promise<Project>;
	onClose(): void;
}

export const websiteChoiceId = (template: WebsiteTemplate) => `website-${template}`;
export const appChoiceId = (template: AppTemplate) => `app-${template}`;

/** A code project template: a website or a web app. */
type CodeChoice = { id: string; name: string; description: string } & (
	| { type: "website"; template: WebsiteTemplate }
	| { type: "app"; template: AppTemplate }
);
const CODE_CHOICES: readonly CodeChoice[] = [
	...WEBSITE_TEMPLATES.map((t): CodeChoice => ({ ...t, type: "website", id: websiteChoiceId(t.template) })),
	...APP_TEMPLATES.map((t): CodeChoice => ({ ...t, type: "app", id: appChoiceId(t.template) })),
];
const templateOf = (id: string) => CODE_CHOICES.find((c) => c.id === id) ?? null;
const choicesOf = (type: CodeChoice["type"]) => CODE_CHOICES.filter((c) => c.type === type).map((c) => c.id);

interface Section {
	id: string;
	name: string;
	/** Choice ids, in display order. */
	choices: string[];
}

/** Real code projects first (what the agent builds), then canvas images by format. */
const SECTIONS: readonly Section[] = [
	{ id: "website", name: "Website", choices: choicesOf("website") },
	{ id: "app", name: "Web app", choices: choicesOf("app") },
	...FORMAT_GROUPS.map((g) => ({ id: g.id, name: g.name, choices: FORMATS.filter((f) => f.group === g.id).map((f) => f.id) })),
	{ id: "custom", name: "Custom size", choices: [CUSTOM_FORMAT_ID] },
];
const CHOICES = SECTIONS.flatMap((s) => s.choices);
const sectionOf = (choice: string) => SECTIONS.find((s) => s.choices.includes(choice)) ?? SECTIONS[0];

/** The radio in the row above/below the current one whose centre is closest horizontally (rows differ per section). */
function verticalNeighbour(radios: HTMLElement[], index: number, down: boolean): number | null {
	const from = radios[index].getBoundingClientRect();
	let best: { i: number; dy: number; dx: number } | null = null;
	for (const [i, el] of radios.entries()) {
		const r = el.getBoundingClientRect();
		const dy = down ? r.top - from.top : from.top - r.top;
		if (dy < 4) continue;
		const dx = Math.abs(r.left + r.width / 2 - (from.left + from.width / 2));
		if (!best || dy < best.dy - 4 || (Math.abs(dy - best.dy) <= 4 && dx < best.dx)) best = { i, dy, dx };
	}
	return best?.i ?? null;
}

/** "New design": a category list, visual format and website template cards, and a name. Creates the project and opens it. */
export function NewDesignDialog({ formatId: initial, prompt: initialPrompt = "", onCreate, onClose }: NewDesignDialogProps) {
	const nameId = useId();
	const formatsId = useId();
	const widthId = useId();
	const heightId = useId();
	const paneRef = useRef<HTMLDivElement>(null);
	const [choice, setChoice] = useState(initial && CHOICES.includes(initial) ? initial : FORMATS[0].id);
	const [section, setSection] = useState(() => sectionOf(choice).id);
	const [custom, setCustom] = useState({ width: "1080", height: "1080" });
	const [name, setName] = useState("");
	const [prompt, setPrompt] = useState(initialPrompt);
	const promptId = useId();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const template = templateOf(choice);
	const format = resolveFormat(choice, custom);
	const isCustom = choice === CUSTOM_FORMAT_ID;
	const customValid = !isCustom || (parseDimension(custom.width) !== null && parseDimension(custom.height) !== null);
	const defaultName = template ? template.name : format.name;
	const projectName = name.trim() || defaultName;

	const sectionEl = (id: string) => paneRef.current?.querySelector<HTMLElement>(`[data-section="${id}"]`) ?? null;

	// A preselected choice outside the first section: start scrolled to it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only on open.
	useEffect(() => {
		const pane = paneRef.current;
		const el = sectionEl(section);
		if (pane && el && section !== SECTIONS[0].id) pane.scrollTop = el.offsetTop - 4;
	}, []);

	const jumpTo = (id: string) => {
		const pane = paneRef.current;
		const el = sectionEl(id);
		if (!pane || !el) return;
		setSection(id);
		pane.scrollTo({ top: el.offsetTop - 4, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
		const target = sectionOf(choice).id === id ? choice : (SECTIONS.find((s) => s.id === id)?.choices[0] ?? choice);
		setChoice(target);
	};

	// The category list follows the scroll position.
	const onScroll = () => {
		const pane = paneRef.current;
		if (!pane) return;
		const atEnd = pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 2;
		let current = SECTIONS[0].id;
		for (const s of SECTIONS) {
			const el = sectionEl(s.id);
			if (el && el.offsetTop - 24 <= pane.scrollTop) current = s.id;
		}
		setSection(atEnd ? SECTIONS[SECTIONS.length - 1].id : current);
	};

	const select = (id: string) => {
		setChoice(id);
		setSection(sectionOf(id).id);
	};

	const onRadioKey = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
		const radios = [...(paneRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
		let next: number | null = null;
		if (e.key === "ArrowRight") next = (index + 1) % radios.length;
		else if (e.key === "ArrowLeft") next = (index - 1 + radios.length) % radios.length;
		else if (e.key === "ArrowDown" || e.key === "ArrowUp") next = verticalNeighbour(radios, index, e.key === "ArrowDown");
		else if (e.key === "Home") next = 0;
		else if (e.key === "End") next = radios.length - 1;
		else return;
		e.preventDefault();
		if (next === null) return;
		select(CHOICES[next]);
		radios[next].focus();
		radios[next].scrollIntoView({ block: "nearest" });
	};

	const create = async () => {
		if (!customValid || busy) return;
		setBusy(true);
		setError(null);
		try {
			let body: CreateProject;
			if (template?.type === "website") body = { name: projectName, type: "website", template: template.template };
			else if (template?.type === "app") body = { name: projectName, type: "app", template: template.template };
			else body = { name: projectName, type: "canvas", size: { width: format.width, height: format.height } };
			const project = await onCreate(body);
			// The editor sends it to the agent once the agent is ready.
			if (template && prompt.trim()) queuePrompt({ projectId: project.id, prompt: prompt.trim() });
			// Full page load: the editor engine starts once per page.
			window.location.assign(projectHref(project));
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	const radio = (id: string, body: ReactNode, wide = false) => {
		const index = CHOICES.indexOf(id);
		return (
			// biome-ignore lint/a11y/useSemanticElements: visual cards with previews; buttons with roving focus style better than radio inputs.
			<button
				key={id}
				type="button"
				role="radio"
				aria-checked={id === choice}
				tabIndex={id === choice ? 0 : -1}
				className="vx-card"
				data-wide={wide ? "" : undefined}
				data-choice={id}
				onClick={() => select(id)}
				onDoubleClick={() => {
					select(id);
					void create();
				}}
				onKeyDown={(e) => onRadioKey(e, index)}
			>
				{body}
			</button>
		);
	};

	return (
		<Dialog
			title="New design"
			subtitle="Pick a format, a website or a web app. Canvas sizes can change later."
			size="lg"
			testId="new-design"
			onClose={onClose}
			autoFocus="none"
			onSubmit={() => void create()}
			footer={
				<>
					<span className="ws-dialog-meta">{template ? "Next.js · Tailwind CSS" : `${format.width} × ${format.height} px`}</span>
					<div className="ws-dialog-actions">
						<button type="button" className="vm-btn" onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="vm-btn is-primary" disabled={!customValid || busy}>
							{busy ? "Creating…" : template?.type === "app" ? "Create web app" : template ? "Create website" : "Create design"}
						</button>
					</div>
				</>
			}
		>
			<div className="ws-field">
				<label className="vm-label" htmlFor={nameId}>
					Name
				</label>
				<input
					id={nameId}
					ref={focusOnMount}
					className="vm-input"
					value={name}
					placeholder={defaultName}
					maxLength={120}
					autoComplete="off"
					spellCheck={false}
					onChange={(e) => setName(e.target.value)}
				/>
			</div>
			<div className="nd">
				<nav className="nd-cats" aria-label="Categories">
					{SECTIONS.map((s) => (
						<button
							key={s.id}
							type="button"
							className="nd-cat"
							aria-current={s.id === section ? "true" : undefined}
							onClick={() => jumpTo(s.id)}
						>
							{s.name}
						</button>
					))}
				</nav>
				<div className="nd-pane" ref={paneRef} onScroll={onScroll}>
					<span id={formatsId} className="vm-sr-only">
						Format
					</span>
					<div role="radiogroup" aria-labelledby={formatsId} className="nd-groups">
						{SECTIONS.map((s) => (
							<section key={s.id} className="nd-group" data-section={s.id} aria-label={s.name}>
								<h3 className="nd-group-title">{s.name}</h3>
								{s.id === "website" && (
									<p className="nd-group-hint">A real Next.js and Tailwind CSS project your agent builds, previewed live.</p>
								)}
								{s.id === "app" && (
									<p className="nd-group-hint">Screens, navigation and state, with local data so it runs without a backend.</p>
								)}
								<div className="nd-grid" data-kind={s.id}>
									{s.choices.map((id) => {
										const t = templateOf(id);
										if (t) {
											return radio(
												id,
												<TileBody
													art={
														t.type === "website" ? (
															<WebsitePreview template={t.template} wellAspect={1.6} />
														) : (
															<AppPreview template={t.template} wellAspect={1.6} />
														)
													}
													name={t.name}
													detail={t.description}
												/>,
												true,
											);
										}
										const f = resolveFormat(id, custom);
										return radio(
											id,
											<TileBody
												art={<FormatPreview formatId={id} width={f.width} height={f.height} wellAspect={1.25} />}
												name={f.name}
												detail={id === CUSTOM_FORMAT_ID ? "Any size" : sizeDetail(f)}
											/>,
										);
									})}
									{s.id === "custom" && (
										<div className="nd-custom">
											<label className="vm-label" htmlFor={widthId}>
												Width
											</label>
											<input
												id={widthId}
												className="vm-input"
												inputMode="numeric"
												value={custom.width}
												aria-invalid={parseDimension(custom.width) === null}
												onFocus={() => select(CUSTOM_FORMAT_ID)}
												onChange={(e) => setCustom({ ...custom, width: e.target.value })}
											/>
											<label className="vm-label" htmlFor={heightId}>
												Height
											</label>
											<input
												id={heightId}
												className="vm-input"
												inputMode="numeric"
												value={custom.height}
												aria-invalid={parseDimension(custom.height) === null}
												onFocus={() => select(CUSTOM_FORMAT_ID)}
												onChange={(e) => setCustom({ ...custom, height: e.target.value })}
											/>
											<p className="vm-hint">
												Pixels, {CUSTOM_MIN}–{CUSTOM_MAX}.
											</p>
										</div>
									)}
								</div>
							</section>
						))}
					</div>
				</div>
			</div>
			{template && (
				<div className="ws-field nd-prompt">
					<label className="vm-label" htmlFor={promptId}>
						First prompt <span className="nd-optional">(optional)</span>
					</label>
					<textarea
						id={promptId}
						className="vm-input"
						rows={2}
						value={prompt}
						maxLength={4000}
						placeholder={
							template.type === "app" ? "e.g. Make it a dashboard for a bike rental shop" : "e.g. A landing page for a coffee roastery"
						}
						onChange={(e) => setPrompt(e.target.value)}
					/>
				</div>
			)}
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</Dialog>
	);
}
