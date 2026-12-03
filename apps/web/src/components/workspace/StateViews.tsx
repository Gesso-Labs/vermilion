"use client";

import { useState } from "react";
import { serverUrl } from "@/lib/api";
import { CommandLine } from "../ui/CopyButton";
import "../agent/agent.css";
import "./workspace.css";

/** The local server can't be reached: how to start it, and a retry. */
export function OfflineState({ onRetry }: { onRetry(): Promise<void> }) {
	const [retrying, setRetrying] = useState(false);
	return (
		<section className="ws-state" data-testid="offline-state" aria-labelledby="ws-offline-title">
			<h1 id="ws-offline-title" className="ws-state-title">
				Start Vermilion&apos;s local server
			</h1>
			<p className="ws-state-body">
				Your workspaces and projects live in folders on this computer. The studio reads and saves them through the local server at{" "}
				<code>{serverUrl()}</code>, which isn&apos;t running. Start it from the repository root:
			</p>
			<CommandLine command="bun run dev" />
			<div className="ws-state-actions">
				<button
					type="button"
					className="vm-btn"
					disabled={retrying}
					onClick={() => {
						setRetrying(true);
						onRetry().finally(() => setRetrying(false));
					}}
				>
					{retrying ? "Retrying…" : "Retry"}
				</button>
			</div>
		</section>
	);
}

/** Anything else that went wrong while loading. */
export function ErrorState({ title, message, onRetry }: { title: string; message: string; onRetry(): void }) {
	return (
		<section className="ws-state" role="alert">
			<h1 className="ws-state-title">{title}</h1>
			<p className="ws-state-body">{message}</p>
			<div className="ws-state-actions">
				<button type="button" className="vm-btn" onClick={onRetry}>
					Retry
				</button>
			</div>
		</section>
	);
}
