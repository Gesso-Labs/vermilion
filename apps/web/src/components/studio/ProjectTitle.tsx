"use client";

import type { SaveState } from "@design-studio/editor-engine";
import { useEffect, useRef, useState } from "react";
import { leaveEditor } from "@/lib/leaveEditor";
import { CONFLICT_MESSAGE } from "@/lib/projectBackend";
import { VermilionMark } from "../brand/VermilionMark";
import { useProjectBackend, useProjectSnapshot, useStudio } from "../engine/StudioEngine";
import "../workspace/editor.css";

const SAVE_LABEL: Record<SaveState, string> = {
	saved: "Saved",
	unsaved: "Saving…",
	saving: "Saving…",
	failed: "Couldn't save",
};

/** Top bar: the project name (click to rename) and its save state; "Vermilion" in browser-autosave mode. */
export function ProjectTitle() {
	const studio = useStudio();
	const backend = useProjectBackend();
	const snapshot = useProjectSnapshot();
	const name = snapshot?.name ?? backend?.name ?? null;

	if (!backend || name === null) return <span className="brand-name">Vermilion</span>;

	const saveState = snapshot?.saveState ?? "saved";
	const conflict = saveState === "failed" && snapshot?.error === CONFLICT_MESSAGE;

	return (
		<div className="project-title">
			<ProjectNameField name={name} disabled={!studio} onRename={(next) => (studio ? studio.project.rename(next) : Promise.resolve())} />
			{snapshot && (
				<span className="save-state" data-state={saveState} title={snapshot.error ?? undefined} role="status" data-testid="save-state">
					{SAVE_LABEL[saveState]}
				</span>
			)}
			{conflict && (
				<div className="save-conflict" role="alert">
					<span>{CONFLICT_MESSAGE}</span>
					<button type="button" className="btn small" onClick={() => window.location.reload()}>
						Reload
					</button>
				</div>
			)}
		</div>
	);
}

interface ProjectNameFieldProps {
	name: string;
	disabled?: boolean;
	/** Stores the new name (trimmed, ≤ 120 characters); a rejection is shown under the top bar. */
	onRename(name: string): Promise<unknown>;
}

/** The project name in the top bar: click to rename inline (Enter saves, Esc cancels). Also sets the tab title. */
export function ProjectNameField({ name, disabled = false, onRename }: ProjectNameFieldProps) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	const [renameError, setRenameError] = useState<string | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	/** Esc: leave the field without renaming. */
	const cancelled = useRef(false);

	useEffect(() => {
		document.title = `${name} · Vermilion`;
	}, [name]);

	useEffect(() => {
		if (!editing) return;
		inputRef.current?.focus();
		inputRef.current?.select();
	}, [editing]);

	const commit = () => {
		setEditing(false);
		const next = draft.trim();
		if (cancelled.current || disabled || !next || next === name) return;
		setRenameError(null);
		onRename(next.slice(0, 120)).catch((err: unknown) => setRenameError(err instanceof Error ? err.message : String(err)));
	};

	return (
		<>
			{editing ? (
				<input
					ref={inputRef}
					className="project-name-input"
					aria-label="Project name"
					value={draft}
					maxLength={120}
					spellCheck={false}
					autoComplete="off"
					onChange={(e) => setDraft(e.target.value)}
					onBlur={commit}
					onKeyDown={(e) => {
						if (e.key === "Enter" || e.key === "Escape") {
							e.preventDefault();
							e.stopPropagation();
							cancelled.current = e.key === "Escape";
							e.currentTarget.blur();
						}
					}}
				/>
			) : (
				<button
					type="button"
					className="project-name"
					title={renameError ?? "Rename project"}
					disabled={disabled}
					data-testid="project-name"
					onClick={() => {
						cancelled.current = false;
						setDraft(name);
						setEditing(true);
					}}
				>
					<span className="vm-ellipsis">{name}</span>
				</button>
			)}
			{renameError && (
				<div className="save-conflict" role="alert">
					<span>Couldn&apos;t rename the project. {renameError}</span>
					<button type="button" className="btn small" onClick={() => setRenameError(null)}>
						Dismiss
					</button>
				</div>
			)}
		</>
	);
}

/**
 * The logo, linking Home. A full page load (the editor engine starts once per page), after saving pending edits:
 * the canvas document by default, or whatever `leave` saves first (the website editor's open file).
 */
export function HomeLink({ leave }: { leave?(href: string): void }) {
	const studio = useStudio();
	return (
		<a
			href="/"
			className="brand-home"
			title="Home"
			aria-label="Home"
			onClick={(e) => {
				if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
				e.preventDefault();
				if (leave) leave("/");
				else leaveEditor(studio, "/");
			}}
		>
			<VermilionMark className="brand-mark" size={16} tone="mono" />
		</a>
	);
}
