"use client";

import type { DevServer } from "@design-studio/workspace";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { CheckIcon, CloseIcon } from "../ui/icons";
import type { CompileState } from "./live";

type PillState = "checking" | "installing" | "starting" | "running" | "failed" | "stopped";

/** What the preview is doing, never what the agent is doing (the agent has its own chip). */
const PILL_LABEL: Record<PillState, string> = {
	checking: "Connecting…",
	installing: "Installing…",
	starting: "Starting…",
	running: "Preview live",
	failed: "Preview failed",
	stopped: "Preview stopped",
};

const EASE = [0.2, 0, 0, 1] as const;

/** Top bar: the preview's dev server state, at the same width from the first frame; opens the log. */
export function DevServerPill({ server, logOpen, onToggleLog }: { server: DevServer | null; logOpen: boolean; onToggleLog(): void }) {
	const state: PillState = server?.state ?? "checking";
	return (
		<button
			type="button"
			className="site-pill"
			data-state={state}
			data-testid="dev-status"
			aria-expanded={logOpen}
			title={logOpen ? "Hide the preview's log" : "The preview's dev server. Show its log"}
			onClick={onToggleLog}
		>
			<span className="site-pill-dot" aria-hidden="true" />
			<AnimatePresence mode="wait" initial={false}>
				<motion.span key={state} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
					{PILL_LABEL[state]}
				</motion.span>
			</AnimatePresence>
			{state === "failed" && <span className="site-pill-action">View log</span>}
		</button>
	);
}

interface StageMessageProps {
	server: DevServer | null;
	/** The preview ran before: a new start says "Restarting the preview" instead of the first-run copy. */
	restarting: boolean;
	requestError: string | null;
	onStart(): void;
	onShowLog(): void;
}

type StepState = "done" | "current" | "pending";

/** The stage while the dev server isn't running: setup steps with the live log tail, or what went wrong. */
export function StageMessage({ server, restarting, requestError, onStart, onShowLog }: StageMessageProps) {
	const offline = requestError && (!server || server.state === "stopped" || server.state === "failed");
	let content: ReactNode;
	let key: string;
	if (offline) {
		key = "offline";
		content = (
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
	} else if (server && (server.state === "failed" || server.state === "stopped")) {
		const failed = server.state === "failed";
		key = server.state;
		content = (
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
	} else {
		key = "progress";
		content = <SetupProgress server={server} restarting={restarting} onShowLog={onShowLog} />;
	}
	return (
		<AnimatePresence mode="wait" initial={false}>
			<motion.div
				key={key}
				className="site-stage-center"
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				exit={{ opacity: 0 }}
				transition={{ duration: 0.16, ease: EASE }}
			>
				{content}
			</motion.div>
		</AnimatePresence>
	);
}

/** Whole seconds since `key` last changed, ticking (install output can stay silent for a while: the time shows it's alive). */
function useElapsed(key: string): number {
	const [elapsed, setElapsed] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the trigger (restart the count), not an input.
	useEffect(() => {
		const start = Date.now();
		setElapsed(0);
		const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
		return () => window.clearInterval(timer);
	}, [key]);
	return elapsed;
}

/** Installing packages → Starting the dev server → Ready, with the newest log lines. */
function SetupProgress({ server, restarting, onShowLog }: { server: DevServer | null; restarting: boolean; onShowLog(): void }) {
	const state = server?.state ?? "starting";
	const installing = state === "installing";
	const steps: { label: string; state: StepState }[] = [
		{ label: "Installing packages", state: installing ? "current" : "done" },
		{ label: "Starting the dev server", state: installing ? "pending" : state === "running" ? "done" : "current" },
		{ label: "Ready", state: state === "running" ? "current" : "pending" },
	];
	const tail = server?.log.slice(-6) ?? [];
	const elapsed = useElapsed(state);
	return (
		<div className="site-stage-message" role="status" aria-busy={server === null} data-testid="dev-progress">
			<h2 className="site-stage-title">{restarting ? "Restarting the preview" : "Setting up the preview"}</h2>
			<p className="site-stage-body">
				{installing
					? restarting
						? "Installing the project's new packages with Bun."
						: "The first start installs the project's packages with Bun. This can take a minute or two."
					: "Next.js is compiling the site."}
			</p>
			<ol className="site-steps">
				{steps.map((step) => (
					<li key={step.label} className="site-step" data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
						<span className="site-step-mark" aria-hidden="true">
							{step.state === "done" && <CheckIcon size={12} />}
						</span>
						<span className="site-step-label">{step.label}</span>
						{step.state === "current" && elapsed >= 2 && <span className="site-step-time">{elapsed} s</span>}
					</li>
				))}
			</ol>
			{tail.length > 0 && (
				<pre className="site-log-tail" data-testid="dev-log-tail">
					{tail.join("\n")}
				</pre>
			)}
			<button type="button" className="vm-link-btn site-stage-link" onClick={onShowLog}>
				View full log
			</button>
		</div>
	);
}

/** Over the frames while Next rebuilds after a change: a thin indeterminate bar (the frames' labels say "Updating…"). */
export function CompileBar({ active }: { active: boolean }) {
	return (
		<AnimatePresence>
			{active && (
				<motion.div
					key="compiling"
					className="site-compile"
					data-testid="compile-status"
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.16 }}
				>
					<span className="site-compile-bar" aria-hidden="true" />
				</motion.div>
			)}
		</AnimatePresence>
	);
}

interface CompileErrorProps {
	compile: CompileState;
	agentBusy: boolean;
	onOpenFile(path: string, line: number | null): void;
	onAskAgent(): void;
	onShowLog(): void;
}

/** Inside the stage when the site doesn't build: the error, a link to its line and a way to have the agent fix it. */
export function CompileErrorOverlay({ compile, agentBusy, onOpenFile, onAskAgent, onShowLog }: CompileErrorProps) {
	const reduce = useReducedMotion();
	const [hidden, setHidden] = useState(false);
	const shown = compile.state === "error" && !hidden;
	// A new error shows again after "Hide".
	const errorKey = compile.state === "error" ? `${compile.file}:${compile.line}:${compile.message}` : "";
	useEffect(() => {
		if (errorKey) setHidden(false);
	}, [errorKey]);

	const { file, line } = compile;
	return (
		<AnimatePresence>
			{shown && (
				<motion.div
					key="compile-error"
					className="site-error-backdrop"
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.16, ease: EASE }}
				>
					<motion.section
						className="site-error"
						role="alert"
						aria-labelledby="site-error-title"
						data-testid="compile-error"
						initial={{ opacity: 0, y: reduce ? 0 : 6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0 }}
						transition={{ duration: 0.16, ease: EASE }}
					>
						<header className="site-error-head">
							<span className="site-error-kicker">Build error</span>
							<h2 id="site-error-title" className="site-error-title">
								The site doesn&apos;t compile
							</h2>
							<button type="button" className="icon-btn" title="Hide" aria-label="Hide the error" onClick={() => setHidden(true)}>
								<CloseIcon size={15} />
							</button>
						</header>
						{file && (
							<button type="button" className="site-error-file" data-testid="compile-error-file" onClick={() => onOpenFile(file, line)}>
								{line ? `${file}:${line}` : file}
							</button>
						)}
						<pre className="site-error-message">
							{compile.message ?? "Next.js reported an error without a message. The log may say more."}
						</pre>
						<div className="site-error-actions">
							<button
								type="button"
								className="vm-btn is-primary is-small"
								disabled={agentBusy}
								title={agentBusy ? "The agent is working" : undefined}
								onClick={onAskAgent}
							>
								Ask the agent to fix it
							</button>
							{file && (
								<button type="button" className="vm-btn is-small" onClick={() => onOpenFile(file, line)}>
									Open in code
								</button>
							)}
							<button type="button" className="vm-link-btn" onClick={onShowLog}>
								View log
							</button>
						</div>
					</motion.section>
				</motion.div>
			)}
		</AnimatePresence>
	);
}

interface LogDrawerProps {
	server: DevServer | null;
	onClose(): void;
	onRestart(): void;
}

/** The dev server's output (install and `next dev`) as it streams in, newest at the bottom. */
export function LogDrawer({ server, onClose, onRestart }: LogDrawerProps) {
	const logRef = useRef<HTMLPreElement>(null);
	const follow = useRef(true);
	const log = server?.log ?? [];
	const text = log.join("\n");
	const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
	const copyTimer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(copyTimer.current), []);

	// Escape closes it, like every other overlay, and gives the focus back to the pill that opened it.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
			e.preventDefault();
			onClose();
			document.querySelector<HTMLElement>('[data-testid="dev-status"]')?.focus();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	// Follow new lines unless the user scrolled up to read.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `text` is the trigger, not an input.
	useEffect(() => {
		const el = logRef.current;
		if (el && follow.current) el.scrollTop = el.scrollHeight;
	}, [text]);

	const copy = () => {
		window.clearTimeout(copyTimer.current);
		navigator.clipboard
			.writeText(text)
			.then(() => setCopied("copied"))
			.catch(() => setCopied("failed"))
			.finally(() => {
				copyTimer.current = window.setTimeout(() => setCopied("idle"), 1800);
			});
	};

	const busy = server?.state === "installing" || server?.state === "starting";
	return (
		<motion.section
			className="site-log"
			aria-labelledby="site-log-title"
			data-testid="dev-log"
			initial={{ opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, y: 8 }}
			transition={{ duration: 0.16, ease: EASE }}
		>
			<header className="site-log-head">
				<h2 id="site-log-title" className="site-log-title">
					Dev server log
				</h2>
				{server?.url && <span className="site-log-url">{server.url}</span>}
				<span className="site-log-spacer" />
				<button type="button" className="btn small" disabled={!text} onClick={copy} aria-live="polite">
					{copied === "copied" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy"}
				</button>
				<button type="button" className="btn small" disabled={busy} onClick={onRestart}>
					Restart
				</button>
				<button type="button" className="icon-btn" title="Close the log" aria-label="Close the log" onClick={onClose}>
					<CloseIcon size={15} />
				</button>
			</header>
			<pre
				ref={logRef}
				className="site-log-text"
				onScroll={(e) => {
					const el = e.currentTarget;
					follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
				}}
			>
				{text || "No output yet."}
			</pre>
		</motion.section>
	);
}
