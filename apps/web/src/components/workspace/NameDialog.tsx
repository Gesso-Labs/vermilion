"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "./Dialog";
import { errorMessage } from "./WorkspaceContext";

interface NameDialogProps {
	title: string;
	subtitle?: string;
	label: string;
	initial: string;
	submitLabel: string;
	onSubmit(name: string): Promise<void>;
	onClose(): void;
	testId?: string;
}

/** Asks for a name (rename a project, create or rename a workspace). Stays open with the error when the request fails. */
export function NameDialog({ title, subtitle, label, initial, submitLabel, onSubmit, onClose, testId }: NameDialogProps) {
	const inputId = useId();
	const errorId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const [name, setName] = useState(initial);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const trimmed = name.trim();

	useEffect(() => {
		inputRef.current?.focus({ preventScroll: true });
		inputRef.current?.select();
	}, []);

	const submit = async () => {
		if (!trimmed || busy) return;
		setBusy(true);
		setError(null);
		try {
			await onSubmit(trimmed);
			onClose();
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	return (
		<Dialog
			title={title}
			subtitle={subtitle}
			size="sm"
			testId={testId}
			autoFocus="none"
			onClose={onClose}
			onSubmit={() => void submit()}
			footer={
				<>
					<span />
					<div className="ws-dialog-actions">
						<button type="button" className="vm-btn" onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="vm-btn is-primary" disabled={!trimmed || trimmed.length > 120 || busy}>
							{submitLabel}
						</button>
					</div>
				</>
			}
		>
			<div className="ws-field">
				<label className="vm-label" htmlFor={inputId}>
					{label}
				</label>
				<input
					id={inputId}
					className="vm-input"
					value={name}
					maxLength={120}
					autoComplete="off"
					spellCheck={false}
					aria-invalid={error !== null}
					aria-describedby={error ? errorId : undefined}
					ref={inputRef}
					onChange={(e) => setName(e.target.value)}
				/>
				{error && (
					<p id={errorId} className="vm-inline-error" role="alert">
						{error}
					</p>
				)}
			</div>
		</Dialog>
	);
}

interface ConfirmDeleteProps {
	name: string;
	onConfirm(): Promise<void>;
	onClose(): void;
}

/** "Delete “Poster”?" The project folder moves to the workspace's `.trash`, so nothing is lost for good. */
export function ConfirmDeleteDialog({ name, onConfirm, onClose }: ConfirmDeleteProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const confirm = async () => {
		setBusy(true);
		setError(null);
		try {
			await onConfirm();
			onClose();
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	return (
		<Dialog
			title={`Delete “${name}”?`}
			size="sm"
			testId="delete-project"
			onClose={onClose}
			footer={
				<>
					<span />
					<div className="ws-dialog-actions">
						<button type="button" className="vm-btn" onClick={onClose}>
							Cancel
						</button>
						<button type="button" className="vm-btn is-danger" disabled={busy} onClick={() => void confirm()}>
							Delete
						</button>
					</div>
				</>
			}
		>
			<p className="vm-hint">The project folder moves to the workspace&apos;s .trash folder, so you can still recover it from disk.</p>
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</Dialog>
	);
}
