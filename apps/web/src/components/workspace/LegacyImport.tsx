"use client";

import type { StudioApi } from "@design-studio/editor-engine";
import type { ProjectFile } from "@design-studio/workspace";
import { useEffect, useState } from "react";
import { errorMessage, useWorkspace } from "./WorkspaceContext";

type Found = { file: ProjectFile; legacy: StudioApi["legacy"] };

/**
 * First run after the update: the design earlier versions autosaved in this browser, offered as a one-click import
 * into the (still empty) workspace. The browser copy is cleared once the project exists on disk.
 */
export function LegacyImportCard() {
	const { workspace, createProject } = useWorkspace();
	const [found, setFound] = useState<Found | null>(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let alive = true;
		// The engine module only loads in the browser; reading the autosave doesn't start the editor.
		import("@design-studio/editor-engine")
			.then(async ({ studio }) => {
				const file = await studio.legacy.readAutosave();
				if (alive && file) setFound({ file, legacy: studio.legacy });
			})
			.catch((err: unknown) => console.warn("Couldn't read the browser autosave", err));
		return () => {
			alive = false;
		};
	}, []);

	if (!found || !workspace) return null;
	const name = found.file.name.trim().slice(0, 120) || "Imported design";

	const importDesign = async () => {
		setBusy(true);
		setError(null);
		try {
			await createProject({ name, type: "canvas", document: found.file });
			await found.legacy.clearAutosave();
			setFound(null);
		} catch (err) {
			setError(errorMessage(err));
			setBusy(false);
		}
	};

	return (
		<section className="ws-import" aria-labelledby="ws-import-title" data-testid="legacy-import">
			<div className="ws-import-text">
				<h2 id="ws-import-title" className="ws-import-title">
					Import your previous design
				</h2>
				<p className="vm-hint">
					“{name}” is saved in this browser by an earlier version of Vermilion. Import it as a project in {workspace.name}.
				</p>
				{error && (
					<p className="vm-inline-error" role="alert">
						{error}
					</p>
				)}
			</div>
			<button type="button" className="vm-btn" disabled={busy} onClick={() => void importDesign()}>
				{busy ? "Importing…" : "Import design"}
			</button>
		</section>
	);
}
