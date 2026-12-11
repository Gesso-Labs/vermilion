"use client";

import type { RendererStatus } from "@design-studio/workspace";
import { useState } from "react";
import { installRenderer } from "@/lib/api";
import { errorMessage } from "./WorkspaceContext";

/** About what the download weighs (Chromium and its headless shell), shown before the user starts it. */
const DOWNLOAD_MB = 250;

interface PreviewBrowserProps {
	renderer: RendererStatus;
	/** Reads the status again (right after starting the install, so the progress shows). */
	onChange(): void;
	/**
	 * "bar": a warning strip (website editor, sidebar) shown only when something is wrong. "row": a settings row that
	 * also says when all is well.
	 */
	variant: "bar" | "row";
}

/**
 * The preview browser the agent takes screenshots with (and the server renders thumbnails with): what's wrong in plain
 * words and an "Install now" button; the server downloads it and the progress shows here.
 */
export function PreviewBrowser({ renderer, onChange, variant }: PreviewBrowserProps) {
	const [requestError, setRequestError] = useState<string | null>(null);
	const [starting, setStarting] = useState(false);
	const { state } = renderer;
	if (variant === "bar" && state === "ok") return null;

	const install = async () => {
		setStarting(true);
		setRequestError(null);
		try {
			await installRenderer();
		} catch (err) {
			setRequestError(errorMessage(err));
		} finally {
			setStarting(false);
			onChange();
		}
	};

	let text: string;
	if (state === "ok") text = "Installed. The agent can look at your sites, and projects get thumbnails.";
	else if (state === "installing")
		text = `Installing the preview browser…${renderer.downloadedMb !== null ? ` ${renderer.downloadedMb} MB` : ""}`;
	else if (state === "failed") text = `The preview browser couldn't be installed: ${renderer.error ?? "unknown error"}`;
	else text = "Screenshots are off: the preview browser isn't installed, so the agent can't look at the sites it builds.";

	const action =
		state === "missing" || state === "failed" ? (
			<button type="button" className="vm-btn is-small is-primary" disabled={starting} onClick={() => void install()}>
				{state === "failed" ? "Try again" : "Install now"}
			</button>
		) : null;

	return (
		<div
			className="vm-preview-browser"
			data-variant={variant}
			data-state={state}
			role={state === "failed" ? "alert" : "status"}
			data-testid="preview-browser"
		>
			{state === "installing" && <span className="vm-preview-browser-spinner" aria-hidden="true" />}
			<span className="vm-preview-browser-text">
				{text}
				{(state === "missing" || state === "failed") && <span className="vm-preview-browser-size"> About {DOWNLOAD_MB} MB.</span>}
				{requestError && <span className="vm-preview-browser-error"> {requestError}</span>}
			</span>
			{action}
		</div>
	);
}
