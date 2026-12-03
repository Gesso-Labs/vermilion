"use client";

import type { CreateProject, Project } from "@design-studio/workspace";
import { useId, useState } from "react";
import { projectHref } from "@/lib/api";
import { FormatStep } from "../onboarding/FormatStep";
import { CUSTOM_FORMAT_ID, FORMATS, parseDimension, resolveFormat } from "../onboarding/formats";
import { Dialog } from "./Dialog";
import { errorMessage } from "./WorkspaceContext";
import "../onboarding/onboarding.css";

interface NewDesignDialogProps {
	/** Preselected format (from a Home shortcut), else the first one. */
	formatId: string | null;
	onCreate(body: CreateProject): Promise<Project>;
	onClose(): void;
}

/** "New design": pick a format (onboarding's cards) and a name, create the project and open it in the editor. */
export function NewDesignDialog({ formatId: initialFormat, onCreate, onClose }: NewDesignDialogProps) {
	const nameId = useId();
	const formatsId = useId();
	const [formatId, setFormatId] = useState(initialFormat ?? FORMATS[0].id);
	const [custom, setCustom] = useState({ width: "1080", height: "1080" });
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const format = resolveFormat(formatId, custom);
	const customValid = formatId !== CUSTOM_FORMAT_ID || (parseDimension(custom.width) !== null && parseDimension(custom.height) !== null);
	const projectName = name.trim() || format.name;

	const create = async () => {
		if (!customValid || busy) return;
		setBusy(true);
		setError(null);
		try {
			const project = await onCreate({ name: projectName, type: "canvas", size: { width: format.width, height: format.height } });
			// Full page load: the editor engine starts once per page.
			window.location.assign(projectHref(project));
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	return (
		<Dialog
			title="New design"
			subtitle="Choose a size. You can resize the artboard later."
			size="lg"
			testId="new-design"
			onClose={onClose}
			onSubmit={() => void create()}
			footer={
				<>
					<span className="ws-dialog-meta">
						{format.width} × {format.height} px
					</span>
					<div className="ws-dialog-actions">
						<button type="button" className="vm-btn" onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="vm-btn is-primary" disabled={!customValid || busy}>
							{busy ? "Creating…" : "Create design"}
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
					className="vm-input"
					value={name}
					placeholder={format.name}
					maxLength={120}
					autoComplete="off"
					spellCheck={false}
					onChange={(e) => setName(e.target.value)}
				/>
			</div>
			<div className="ws-field">
				<span id={formatsId} className="vm-label">
					Format
				</span>
				<FormatStep formatId={formatId} custom={custom} onFormat={setFormatId} onCustom={setCustom} labelledBy={formatsId} columns={3} />
			</div>
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</Dialog>
	);
}
