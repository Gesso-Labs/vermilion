"use client";

import type { DevServer } from "@design-studio/workspace";
import { useEffect, useRef } from "react";
import { CloseIcon } from "../ui/icons";

type PillState = "checking" | "starting" | "running" | "failed" | "stopped";

const PILL_LABEL: Record<PillState, string> = {
	checking: "Starting…",
	starting: "Starting…",
	running: "Running",
	failed: "Failed",
	stopped: "Stopped",
};

function pillState(server: DevServer | null): PillState {
	if (!server) return "checking";
	if (server.state === "installing") return "starting";
	return server.state;
}

/** Top bar: the dev server's state; opens the log. */
export function DevServerPill({ server, logOpen, onToggleLog }: { server: DevServer | null; logOpen: boolean; onToggleLog(): void }) {
	const state = pillState(server);
	return (
		<button
			type="button"
			className="site-pill"
			data-state={state}
			data-testid="dev-status"
			aria-expanded={logOpen}
			title={logOpen ? "Hide the dev server log" : "Show the dev server log"}
			onClick={onToggleLog}
		>
			<span className="site-pill-dot" aria-hidden="true" />
			<span>{PILL_LABEL[state]}</span>
			{state === "failed" && <span className="site-pill-action">View log</span>}
		</button>
	);
}

interface StageMessageProps {
	server: DevServer | null;
	requestError: string | null;
	onStart(): void;
	onShowLog(): void;
}

/** The stage while the dev server isn't running: install/start progress with the log tail, or what went wrong. */
export function StageMessage({ server, requestError, onStart, onShowLog }: StageMessageProps) {
	if (requestError && (!server || server.state === "stopped" || server.state === "failed")) {
		return (
			<div className="site-stage-message" role="alert">
				<h2 className="site-stage-title">Couldn&apos;t start the preview</h2>
				<p className="site-stage-body">{requestError}</p>
				<div className="site-stage-actions">
					<button type="button" className="vm-btn is-primary is-small" onClick={onStart}>
						Try again
					</button>
				</div>
			</div>
		);
	}
	if (!server) return <div className="site-stage-message" aria-busy="true" />;
	if (server.state === "failed" || server.state === "stopped") {
		const failed = server.state === "failed";
		return (
			<div className="site-stage-message" role={failed ? "alert" : "status"}>
				<h2 className="site-stage-title">{failed ? "The dev server stopped" : "The dev server isn't running"}</h2>
				<p className="site-stage-body">
					{failed
						? (server.error ?? "It exited with an error.")
						: "Start it to see the site. Vermilion runs the project's own Next.js dev server."}
				</p>
				<div className="site-stage-actions">
					<button type="button" className="vm-btn is-primary is-small" onClick={onStart}>
						{failed ? "Start again" : "Start"}
					</button>
					{failed && (
						<button type="button" className="vm-btn is-small" onClick={onShowLog}>
							View log
						</button>
					)}
				</div>
			</div>
		);
	}
	const installing = server.state === "installing";
	const tail = server.log.slice(-6);
	return (
		<div className="site-stage-message" role="status" data-testid="dev-progress">
			<h2 className="site-stage-title">{installing ? "Installing dependencies…" : "Starting the dev server…"}</h2>
			<p className="site-stage-body">
				{installing
					? "The first start installs the project's packages with Bun. This can take a minute or two."
					: "Next.js is compiling the site."}
			</p>
			{tail.length > 0 && <pre className="site-log-tail">{tail.join("\n")}</pre>}
			<button type="button" className="vm-link-btn site-stage-link" onClick={onShowLog}>
				View full log
			</button>
		</div>
	);
}

interface LogDrawerProps {
	server: DevServer | null;
	onClose(): void;
	onRestart(): void;
}

/** The dev server's recent output (install and `next dev`), newest at the bottom. */
export function LogDrawer({ server, onClose, onRestart }: LogDrawerProps) {
	const logRef = useRef<HTMLPreElement>(null);
	const log = server?.log ?? [];
	const text = log.join("\n");

	// Follow new lines unless the user scrolled up to read.
	useEffect(() => {
		const el = logRef.current;
		if (!el) return;
		if (el.scrollHeight - el.scrollTop - el.clientHeight < 48 || !text) el.scrollTop = el.scrollHeight;
	}, [text]);

	const busy = server?.state === "installing" || server?.state === "starting";
	return (
		<section className="site-log" aria-labelledby="site-log-title" data-testid="dev-log">
			<header className="site-log-head">
				<h2 id="site-log-title" className="site-log-title">
					Dev server log
				</h2>
				{server?.url && <span className="site-log-url">{server.url}</span>}
				<span className="site-log-spacer" />
				<button type="button" className="btn small" disabled={busy} onClick={onRestart}>
					Restart
				</button>
				<button type="button" className="icon-btn" title="Close the log" aria-label="Close the log" onClick={onClose}>
					<CloseIcon size={15} />
				</button>
			</header>
			<pre ref={logRef} className="site-log-text">
				{text || "No output yet."}
			</pre>
		</section>
	);
}
