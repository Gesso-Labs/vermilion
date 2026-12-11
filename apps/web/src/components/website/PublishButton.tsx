"use client";

import type { PublishConnection, PublishStatus } from "@design-studio/workspace";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cancelPublish, connectPublish, disconnectPublish, getPublishConnection, getPublishStatus, startPublish } from "@/lib/api";
import { CopyButton } from "../ui/CopyButton";
import { ChevronDownIcon, ExternalLinkIcon } from "../ui/icons";
import { errorMessage } from "../workspace/WorkspaceContext";
import "./publish.css";

const TOKENS_URL = "https://vercel.com/account/tokens";
/** How often the status is read while a publish runs. */
const ACTIVE_POLL_MS = 1000;
/** After the project's files change, the status ("changed since") is read again once they've settled. */
const FILES_SETTLE_MS = 1500;

const isActive = (status: PublishStatus | null) =>
	status?.state === "checking" || status?.state === "uploading" || status?.state === "building";

/** The prompt "Ask the agent to fix it" puts in the composer when the build on Vercel failed. */
export function publishFixPrompt(status: PublishStatus): string {
	const error = status.error?.detail ?? status.error?.message ?? "";
	return `Publishing the site to Vercel failed: its production build (next build) stopped with this error. Fix it, run site_check, and tell me when it's ready to publish again:\n\n${error}`;
}

/** "just now", "2 min ago", "3 h ago", "Dec 4". */
export function ago(iso: string, now: number): string {
	const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
	if (seconds < 45) return "just now";
	if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
	if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
	return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The publish state of a project: read on open, every second while publishing, and after its files changed. */
function usePublish(workspaceId: string, projectId: string, filesKey: number) {
	const [status, setStatus] = useState<PublishStatus | null>(null);
	const [connection, setConnection] = useState<PublishConnection | null>(null);
	const [requestError, setRequestError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		try {
			const [next, conn] = await Promise.all([getPublishStatus(workspaceId, projectId), getPublishConnection()]);
			setStatus(next);
			setConnection(conn);
			setRequestError(null);
		} catch (err) {
			setRequestError(errorMessage(err));
		}
	}, [workspaceId, projectId]);

	useEffect(() => {
		void refresh();
		const onFocus = () => void refresh();
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [refresh]);

	useEffect(() => {
		if (filesKey === 0) return;
		const timer = window.setTimeout(() => void refresh(), FILES_SETTLE_MS);
		return () => window.clearTimeout(timer);
	}, [filesKey, refresh]);

	const active = isActive(status);
	useEffect(() => {
		if (!active) return;
		const timer = window.setInterval(() => void refresh(), ACTIVE_POLL_MS);
		return () => window.clearInterval(timer);
	}, [active, refresh]);

	const run = useCallback(
		async (action: () => Promise<PublishStatus>) => {
			try {
				setStatus(await action());
				setRequestError(null);
			} catch (err) {
				setRequestError(errorMessage(err));
				void refresh();
			}
		},
		[refresh],
	);

	return {
		status,
		connection,
		setConnection,
		requestError,
		publish: () => run(() => startPublish(workspaceId, projectId)),
		cancel: () => run(() => cancelPublish(workspaceId, projectId)),
	};
}

interface PublishButtonProps {
	workspaceId: string;
	projectId: string;
	/** Bumped when the project's files change (live events), so "changed since" follows. */
	filesKey: number;
	agentBusy: boolean;
	/** Puts a prompt in the agent's composer. */
	onAskAgent(text: string): void;
}

/** The top bar's Publish button and its popover: connect Vercel, publish, follow the build, the live address. */
export function PublishButton({ workspaceId, projectId, filesKey, agentBusy, onAskAgent }: PublishButtonProps) {
	const { status, connection, setConnection, requestError, publish, cancel } = usePublish(workspaceId, projectId, filesKey);
	const [open, setOpen] = useState(false);
	const rootRef = useRef<HTMLDivElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const popoverId = useId();

	useEffect(() => {
		if (!open) return;
		const onPointer = (e: PointerEvent) => {
			if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", onPointer, true);
		return () => document.removeEventListener("pointerdown", onPointer, true);
	}, [open]);

	const active = isActive(status);
	const live = status?.url != null && status.state !== "error";
	const label = active ? "Publishing…" : live ? (status?.changed ? "Live · Update" : "Live") : "Publish";
	const tone = active ? "busy" : status?.state === "error" ? "error" : live ? "live" : "idle";

	return (
		<div className="pub-root" ref={rootRef}>
			<button
				ref={triggerRef}
				type="button"
				className={`vm-btn is-small pub-trigger${tone === "idle" ? " is-primary" : ""}`}
				data-state={tone}
				data-testid="publish-button"
				aria-expanded={open}
				aria-controls={open ? popoverId : undefined}
				onClick={() => setOpen((v) => !v)}
			>
				{tone !== "idle" && <span className="pub-dot" aria-hidden="true" />}
				{label}
				<ChevronDownIcon size={14} />
			</button>
			<AnimatePresence>
				{open && (
					<motion.div
						key="publish"
						id={popoverId}
						role="dialog"
						aria-label="Publish"
						className="pub-popover"
						data-testid="publish-popover"
						initial={{ opacity: 0, y: -4 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: -4 }}
						transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
						onKeyDown={(e) => {
							if (e.key === "Escape") {
								e.stopPropagation();
								setOpen(false);
								triggerRef.current?.focus();
							}
						}}
					>
						{connection === null || status === null ? (
							<p className="pub-text" role="status">
								{requestError ?? "Checking…"}
							</p>
						) : !connection.set ? (
							<ConnectView onConnected={setConnection} />
						) : (
							<PublishView
								status={status}
								connection={connection}
								requestError={requestError}
								agentBusy={agentBusy}
								onPublish={publish}
								onCancel={cancel}
								onDisconnect={async () => setConnection(await disconnectPublish())}
								onAskAgent={() => {
									onAskAgent(publishFixPrompt(status));
									setOpen(false);
								}}
							/>
						)}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}

/** Paste a Vercel token (checked with Vercel before it's saved), optionally with a team. `compact`: without the heading. */
export function ConnectView({ onConnected, compact = false }: { onConnected(next: PublishConnection): void; compact?: boolean }) {
	const tokenId = useId();
	const teamId = useId();
	const [token, setToken] = useState("");
	const [team, setTeam] = useState("");
	const [showTeam, setShowTeam] = useState(false);
	const [phase, setPhase] = useState<"idle" | "saving" | "error">("idle");
	const [message, setMessage] = useState("");

	const save = async () => {
		if (!token.trim()) {
			setPhase("error");
			setMessage("Paste your Vercel token first.");
			return;
		}
		setPhase("saving");
		try {
			onConnected(await connectPublish(token.trim(), team.trim() || undefined));
		} catch (err) {
			setPhase("error");
			setMessage(errorMessage(err));
		}
	};

	return (
		<form
			className="pub-body"
			onSubmit={(e) => {
				e.preventDefault();
				void save();
			}}
		>
			{!compact && <h2 className="pub-title">Publish to Vercel</h2>}
			<p className="pub-text">
				Vermilion puts your site online with Vercel, which has a free plan. Connect your account with a token: it's saved on this computer
				and only ever sent to Vercel.
			</p>
			<div className="pub-field">
				<span className="pub-field-head">
					<label htmlFor={tokenId} className="vm-label">
						Vercel token
					</label>
					<a className="vm-link" href={TOKENS_URL} target="_blank" rel="noopener noreferrer">
						Create a token
					</a>
				</span>
				<input
					id={tokenId}
					className="vm-input is-mono"
					type="password"
					autoComplete="off"
					spellCheck={false}
					placeholder="Paste the token"
					value={token}
					disabled={phase === "saving"}
					aria-invalid={phase === "error"}
					onChange={(e) => {
						setToken(e.target.value);
						if (phase === "error") setPhase("idle");
					}}
				/>
			</div>
			{showTeam ? (
				<div className="pub-field">
					<label htmlFor={teamId} className="vm-label">
						Team ID <span className="vm-label-dim">(optional)</span>
					</label>
					<input
						id={teamId}
						className="vm-input is-mono"
						autoComplete="off"
						spellCheck={false}
						placeholder="team_…"
						value={team}
						disabled={phase === "saving"}
						onChange={(e) => setTeam(e.target.value)}
					/>
				</div>
			) : (
				<button type="button" className="vm-link-btn pub-small-link" onClick={() => setShowTeam(true)}>
					Publish to a team instead
				</button>
			)}
			{phase === "error" ? (
				<p className="vm-inline-error" role="alert">
					{message}
				</p>
			) : null}
			<div className="pub-actions">
				<button type="submit" className="vm-btn is-primary is-small" disabled={phase === "saving"}>
					{phase === "saving" ? "Checking the token…" : "Connect Vercel"}
				</button>
			</div>
		</form>
	);
}

interface PublishViewProps {
	status: PublishStatus;
	connection: PublishConnection;
	requestError: string | null;
	agentBusy: boolean;
	onPublish(): void;
	onCancel(): void;
	onDisconnect(): Promise<void>;
	onAskAgent(): void;
}

function PublishView({ status, connection, requestError, agentBusy, onPublish, onCancel, onDisconnect, onAskAgent }: PublishViewProps) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 30_000);
		return () => window.clearInterval(timer);
	}, []);
	const active = isActive(status);
	const { state, url, error } = status;
	const host = url?.replace(/^https?:\/\//, "") ?? null;

	return (
		<div className="pub-body" data-state={state}>
			{active ? (
				<>
					<h2 className="pub-title">Publishing</h2>
					<Progress status={status} />
				</>
			) : state === "error" && error ? (
				<>
					<h2 className="pub-title" data-tone="error">
						Publishing failed
					</h2>
					<p className="pub-text" role="alert">
						{error.message}
					</p>
					{error.detail && <pre className="pub-error">{error.detail}</pre>}
				</>
			) : url && host ? (
				<>
					<h2 className="pub-title">
						<span className="pub-live-dot" aria-hidden="true" />
						Live
					</h2>
					<div className="pub-url">
						<a href={url} target="_blank" rel="noopener noreferrer" data-testid="publish-url">
							<span className="pub-host">{host}</span>
							<ExternalLinkIcon size={13} />
						</a>
						<CopyButton text={url} />
					</div>
					<p className="pub-meta">
						{status.publishedAt ? `Updated ${ago(status.publishedAt, now)}` : null}
						{status.changed ? " · You changed the site since" : ""}
					</p>
				</>
			) : (
				<>
					<h2 className="pub-title">Ready to publish</h2>
					<dl className="pub-facts">
						<dt>Site</dt>
						<dd className="pub-mono">{status.name}.vercel.app</dd>
						<dt>Uploads</dt>
						<dd>
							{status.files ? `${status.files.count} files · ${formatBytes(status.files.bytes)}` : "…"}
							<span className="pub-hint">Without node_modules, .env files and what .gitignore leaves out.</span>
						</dd>
					</dl>
				</>
			)}

			{status.warnings.length > 0 && (
				<ul className="pub-warnings">
					{status.warnings.map((w) => (
						<li key={w} className="vm-inline-warn">
							{w}
						</li>
					))}
				</ul>
			)}
			{status.log.length > 0 && <BuildLog lines={status.log} open={state === "error" && !error?.detail} />}
			{requestError && (
				<p className="vm-inline-error" role="alert">
					{requestError}
				</p>
			)}

			<div className="pub-actions">
				{active ? (
					<button type="button" className="vm-btn is-small" onClick={onCancel}>
						Cancel
					</button>
				) : state === "error" && error?.code === "auth" ? (
					<button type="button" className="vm-btn is-primary is-small" onClick={() => void onDisconnect()}>
						Connect again
					</button>
				) : state === "error" ? (
					<>
						{error?.code === "build" && (
							<button
								type="button"
								className="vm-btn is-primary is-small"
								disabled={agentBusy}
								title={agentBusy ? "The agent is working" : undefined}
								onClick={onAskAgent}
							>
								Ask the agent to fix it
							</button>
						)}
						<button type="button" className={`vm-btn is-small${error?.code === "build" ? "" : " is-primary"}`} onClick={onPublish}>
							Try again
						</button>
					</>
				) : url ? (
					<button
						type="button"
						className={`vm-btn is-small${status.changed ? " is-primary" : ""}`}
						data-testid="publish-start"
						onClick={onPublish}
					>
						{status.changed ? "Publish changes" : "Publish again"}
					</button>
				) : (
					<button type="button" className="vm-btn is-primary is-small" data-testid="publish-start" onClick={onPublish}>
						Publish
					</button>
				)}
				{status.inspectUrl && !active && (
					<a className="vm-link pub-small-link" href={status.inspectUrl} target="_blank" rel="noopener noreferrer">
						View on Vercel
					</a>
				)}
			</div>
			<p className="pub-account">
				<span>
					Vercel · {connection.user}
					{connection.team ? ` · ${connection.team}` : ""}
				</span>
				{!active && (
					<button type="button" className="vm-link-btn pub-small-link" onClick={() => void onDisconnect()}>
						Disconnect
					</button>
				)}
			</p>
		</div>
	);
}

function Progress({ status }: { status: PublishStatus }) {
	const [start] = useState(() => Date.now());
	const [elapsed, setElapsed] = useState(0);
	useEffect(() => {
		const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
		return () => window.clearInterval(timer);
	}, [start]);
	const { state, upload } = status;
	const line =
		state === "checking"
			? "Checking the code"
			: state === "uploading"
				? upload && upload.total > 0
					? `Uploading ${upload.done} of ${upload.total} files`
					: "Preparing the files"
				: "Building on Vercel";
	const fraction = state === "uploading" && upload && upload.total > 0 ? upload.done / upload.total : null;
	return (
		<div className="pub-progress" role="status" data-testid="publish-progress">
			<p className="pub-progress-line">
				<span>{line}…</span>
				{elapsed >= 2 && <span className="pub-progress-time">{elapsed} s</span>}
			</p>
			<span className="pub-bar" data-indeterminate={fraction === null || undefined} aria-hidden="true">
				{fraction !== null && <span style={{ width: `${Math.round(fraction * 100)}%` }} />}
			</span>
		</div>
	);
}

function BuildLog({ lines, open }: { lines: string[]; open: boolean }) {
	const ref = useRef<HTMLPreElement>(null);
	const text = lines.join("\n");
	// Follow the newest line.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `text` is the trigger, not an input.
	useEffect(() => {
		const el = ref.current;
		if (el) el.scrollTop = el.scrollHeight;
	}, [text]);
	return (
		<details className="pub-log" open={open || undefined}>
			<summary>Build log</summary>
			<pre ref={ref} data-testid="publish-log">
				{text}
			</pre>
		</details>
	);
}
