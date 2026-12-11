"use client";

import type { Project, Workspace } from "@design-studio/workspace";
import { motion, useIsPresent } from "motion/react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { lastActive, listProjects, listWorkspaces, projectHref } from "@/lib/api";
import { timeAgo } from "@/lib/time";
import { CheckIcon } from "../ui/icons";
import { useModal } from "../ui/modal";
import { errorMessage } from "./WorkspaceContext";
import "../agent/agent.css";
import "./palette.css";
import "./workspace.css";

export interface PaletteAction {
	id: string;
	label: string;
	/** Extra words that find it ("create", "settings"…). */
	keywords?: string;
	run(): void;
}

/** A group of items the editor adds above projects (e.g. the website's pages and files). */
export interface PaletteGroup {
	/** Unique; prefixes the option ids. */
	id: string;
	label: string;
	items: (PaletteAction & { detail?: string })[];
	/** How many items show before the user types (0: only search results). */
	idleLimit: number;
}

interface CommandPaletteProps {
	/** Workspace whose projects to search; null: the current one. */
	workspaceId: string | null;
	/** The project open in the editor: not offered as a project to go to. */
	currentProjectId?: string;
	actions: PaletteAction[];
	/** Searched before projects and actions. */
	groups?: PaletteGroup[];
	/** What the search field finds, e.g. "pages, files, projects and actions". */
	searchLabel?: string;
	onSwitchWorkspace(id: string): Promise<void>;
	onClose(): void;
}

interface Option {
	id: string;
	label: string;
	detail?: string;
	checked?: boolean;
	run(): void;
}

interface Group {
	label: string;
	options: Option[];
}

/** Lower is better; null: no match. Prefix, then word start, then substring, then letters in order. */
function matchScore(text: string, query: string): number | null {
	if (!query) return 0;
	const t = text.toLowerCase();
	const index = t.indexOf(query);
	if (index === 0) return 0;
	if (index > 0) return /[\s\-_.·]/.test(t[index - 1] ?? "") ? 1 : 2;
	let at = 0;
	for (const ch of query) {
		at = t.indexOf(ch, at);
		if (at < 0) return null;
		at++;
	}
	return 3;
}

function search<T>(items: T[], query: string, text: (item: T) => string): T[] {
	const q = query.trim().toLowerCase();
	return items
		.map((item, i) => ({ item, i, score: matchScore(text(item), q) }))
		.filter((r): r is { item: T; i: number; score: number } => r.score !== null)
		.sort((a, b) => a.score - b.score || a.i - b.i)
		.map((r) => r.item);
}

type Data = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; workspaces: Workspace[]; projects: Project[] };

/**
 * Ctrl+K: find a project of the workspace and open it, or run an action. Keyboard first (arrows, Enter, Esc);
 * a combobox over a listbox. Render inside <AnimatePresence>.
 */
export function CommandPalette({
	workspaceId,
	currentProjectId,
	actions,
	groups: extraGroups,
	searchLabel = "projects and actions",
	onSwitchWorkspace,
	onClose,
}: CommandPaletteProps) {
	const ref = useRef<HTMLDivElement>(null);
	const present = useIsPresent();
	useModal(ref, present);
	const listId = useId();
	const optionPrefix = useId();
	const [query, setQuery] = useState("");
	const [mode, setMode] = useState<"root" | "workspaces">("root");
	const [active, setActive] = useState(0);
	const [data, setData] = useState<Data>({ state: "loading" });
	const [switchError, setSwitchError] = useState<string | null>(null);

	useEffect(() => {
		let alive = true;
		listWorkspaces()
			.then(async (workspaces) => {
				const id = workspaceId ?? (workspaces.find((w) => w.current) ?? workspaces[0])?.id;
				const projects = id ? await listProjects(id) : [];
				if (alive) setData({ state: "ready", workspaces, projects });
			})
			.catch((err: unknown) => {
				if (alive) setData({ state: "error", message: errorMessage(err) });
			});
		return () => {
			alive = false;
		};
	}, [workspaceId]);

	const groups = useMemo<Group[]>(() => {
		if (mode === "workspaces") {
			const workspaces = data.state === "ready" ? data.workspaces : [];
			const currentId = workspaceId ?? workspaces.find((w) => w.current)?.id;
			const options = search(workspaces, query, (w) => w.name).map(
				(w): Option => ({
					id: `ws-${w.id}`,
					label: w.name,
					detail: w.path,
					checked: w.id === currentId,
					run: () => {
						setSwitchError(null);
						onSwitchWorkspace(w.id)
							.then(onClose)
							.catch((err: unknown) => setSwitchError(errorMessage(err)));
					},
				}),
			);
			return [{ label: "Workspaces", options }];
		}
		const result: Group[] = [];
		for (const group of extraGroups ?? []) {
			const items = query.trim()
				? search(group.items, query, (i) => `${i.label} ${i.keywords ?? ""}`).slice(0, 8)
				: group.items.slice(0, group.idleLimit);
			const options = items.map(
				(i): Option => ({
					id: `${group.id}-${i.id}`,
					label: i.label,
					detail: i.detail,
					run: () => {
						onClose();
						i.run();
					},
				}),
			);
			if (options.length > 0) result.push({ label: group.label, options });
		}
		if (data.state === "ready") {
			const others = data.projects.filter((p) => p.id !== currentProjectId);
			const projects = query.trim()
				? search(others, query, (p) => p.name)
				: [...others].sort((a, b) => lastActive(b) - lastActive(a)).slice(0, 5);
			const options = projects.slice(0, 8).map(
				(p): Option => ({
					id: `project-${p.id}`,
					label: p.name,
					detail: `Edited ${timeAgo(p.updatedAt)}`,
					run: () => window.location.assign(projectHref(p)),
				}),
			);
			if (options.length > 0) result.push({ label: query.trim() ? "Projects" : "Recent projects", options });
		}
		const switchWorkspace: PaletteAction = {
			id: "switch-workspace",
			label: "Switch workspace…",
			keywords: "change open",
			run: () => {
				setMode("workspaces");
				setQuery("");
				setActive(0);
			},
		};
		const actionOptions = search([...actions, switchWorkspace], query, (a) => `${a.label} ${a.keywords ?? ""}`).map(
			(a): Option => ({
				id: `action-${a.id}`,
				label: a.label,
				run:
					a === switchWorkspace
						? a.run
						: () => {
								onClose();
								a.run();
							},
			}),
		);
		if (actionOptions.length > 0) result.push({ label: "Actions", options: actionOptions });
		return result;
	}, [mode, data, query, actions, extraGroups, workspaceId, currentProjectId, onSwitchWorkspace, onClose]);

	const options = groups.flatMap((g) => g.options);
	const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
	const activeOption = options[activeIndex];
	const optionId = (option: Option) => `${optionPrefix}-${option.id}`;

	useEffect(() => {
		if (!activeOption) return;
		document.getElementById(`${optionPrefix}-${activeOption.id}`)?.scrollIntoView({ block: "nearest" });
	}, [activeOption, optionPrefix]);

	const back = () => {
		setMode("root");
		setQuery("");
		setActive(0);
		setSwitchError(null);
	};

	const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			if (options.length === 0) return;
			const step = e.key === "ArrowDown" ? 1 : -1;
			setActive((activeIndex + step + options.length) % options.length);
		} else if (e.key === "Enter") {
			e.preventDefault();
			activeOption?.run();
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			if (mode === "workspaces") back();
			else onClose();
		} else if (e.key === "Backspace" && query === "" && mode === "workspaces") {
			e.preventDefault();
			back();
		}
	};

	let empty: string | null = null;
	if (data.state === "error") empty = `Couldn't load projects. ${data.message}`;
	else if (options.length === 0) empty = data.state === "loading" ? "Loading…" : `No results for “${query.trim()}”`;

	return (
		<motion.div
			className="ws-palette-layer"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			exit={{ opacity: 0 }}
			transition={{ duration: 0.12 }}
		>
			<button
				type="button"
				className="vm-dialog-scrim ws-palette-scrim"
				aria-label="Close command palette"
				tabIndex={-1}
				onClick={onClose}
			/>
			<motion.div
				ref={ref}
				role="dialog"
				aria-modal="true"
				aria-label="Command palette"
				className="ws-palette"
				data-testid="command-palette"
				data-palette=""
				initial={{ opacity: 0, y: -6 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: -4 }}
				transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
			>
				<div className="ws-palette-head">
					{mode === "workspaces" && (
						<button type="button" className="ws-palette-crumb" onClick={back}>
							Switch workspace
						</button>
					)}
					<input
						className="ws-palette-input"
						role="combobox"
						aria-expanded="true"
						aria-controls={listId}
						aria-autocomplete="list"
						aria-activedescendant={activeOption ? optionId(activeOption) : undefined}
						aria-label={mode === "workspaces" ? "Search workspaces" : `Search ${searchLabel}`}
						placeholder={mode === "workspaces" ? "Search workspaces…" : `Search ${searchLabel}…`}
						autoComplete="off"
						spellCheck={false}
						// biome-ignore lint/a11y/noAutofocus: the palette exists to be typed into.
						autoFocus
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setActive(0);
						}}
						onKeyDown={onKeyDown}
					/>
				</div>
				<div className="ws-palette-list" role="listbox" id={listId} aria-label="Results">
					{groups.map((group) => (
						// biome-ignore lint/a11y/useSemanticElements: an ARIA group inside a listbox; a fieldset isn't allowed there.
						<div key={group.label} role="group" aria-label={group.label} className="ws-palette-group">
							<div className="ws-palette-group-label" aria-hidden="true">
								{group.label}
							</div>
							{group.options.map((option) => {
								const selected = option === activeOption;
								return (
									// The combobox input owns the keyboard (aria-activedescendant); options only take the pointer.
									// biome-ignore lint/a11y/useKeyWithClickEvents: see above
									<div
										key={option.id}
										id={optionId(option)}
										role="option"
										aria-selected={selected}
										aria-checked={option.checked}
										tabIndex={-1}
										className="ws-palette-option"
										onPointerMove={() => {
											if (!selected) setActive(options.indexOf(option));
										}}
										onPointerDown={(e) => e.preventDefault()}
										onClick={option.run}
									>
										{option.checked !== undefined && (
											<span className="ws-palette-check" aria-hidden="true">
												{option.checked && <CheckIcon size={14} />}
											</span>
										)}
										<span className="ws-palette-label vm-ellipsis">{option.label}</span>
										{option.detail && <span className="ws-palette-detail vm-ellipsis">{option.detail}</span>}
									</div>
								);
							})}
						</div>
					))}
					{empty && (
						<p className="ws-palette-empty" role="status">
							{empty}
						</p>
					)}
				</div>
				{switchError && (
					<p className="ws-palette-error" role="alert">
						{switchError}
					</p>
				)}
				<footer className="ws-palette-foot" aria-hidden="true">
					<span>
						<kbd className="ws-kbd">↑</kbd>
						<kbd className="ws-kbd">↓</kbd> to move
					</span>
					<span>
						<kbd className="ws-kbd">Enter</kbd> to open
					</span>
					<span>
						<kbd className="ws-kbd">Esc</kbd> {mode === "workspaces" ? "to go back" : "to close"}
					</span>
				</footer>
			</motion.div>
		</motion.div>
	);
}

/**
 * Ctrl+K (Cmd+K) toggles the palette from anywhere on the page, inputs included (the editor doesn't use the
 * combination). Ignored while another dialog is open.
 */
export function useCommandPaletteShortcut(toggle: () => void) {
	useEffect(() => {
		const onKeyDown = (e: globalThis.KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.code !== "KeyK") return;
			if (document.querySelector('[aria-modal="true"]:not([data-palette]), dialog[open]')) return;
			e.preventDefault();
			e.stopPropagation();
			toggle();
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [toggle]);
}
