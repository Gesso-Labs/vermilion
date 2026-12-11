"use client";

import { useEffect, useRef, useState } from "react";
import { getStatus, serverUrl } from "@/lib/api";
import { CommandLine } from "../ui/CopyButton";
import "../agent/agent.css";
import "./workspace.css";

/** While the local server is offline it is asked again this often; the page comes back by itself once it answers. */
const OFFLINE_RETRY_MS = 2000;

/**
 * The local server can't be reached: the page waits for it (asking every 2 s) and comes back on its own; meanwhile it
 * says how to start it. `homeLink`: inside a project, a way back to Home.
 */
export function OfflineState({ onRetry, homeLink = false }: { onRetry(): Promise<void>; homeLink?: boolean }) {
	const [retrying, setRetrying] = useState(false);
	const retry = useRef(onRetry);
	retry.current = onRetry;

	useEffect(() => {
		let alive = true;
		let timer: number | undefined;
		const check = async () => {
			try {
				await getStatus();
			} catch {
				if (alive) timer = window.setTimeout(() => void check(), OFFLINE_RETRY_MS);
				return;
			}
			if (alive) await retry.current();
		};
		timer = window.setTimeout(() => void check(), OFFLINE_RETRY_MS);
		return () => {
			alive = false;
			window.clearTimeout(timer);
		};
	}, []);

	return (
		<section className="ws-state" data-testid="offline-state" aria-labelledby="ws-offline-title">
			<p className="ws-state-waiting" role="status">
				<span className="ws-building-spinner" aria-hidden="true" />
				Waiting for the local server…
			</p>
			<h1 id="ws-offline-title" className="ws-state-title">
				Vermilion&apos;s local server isn&apos;t running
			</h1>
			<p className="ws-state-body">
				Your projects live in folders on this computer, and the studio opens them through a small server on it (<code>{serverUrl()}</code>).
				Start it and this page comes back by itself. From the Vermilion folder, run:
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
					{retrying ? "Checking…" : "Check now"}
				</button>
				{homeLink && (
					<a className="vm-btn" href="/">
						Go to Home
					</a>
				)}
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
