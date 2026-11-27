"use client";

import type { AgentSnapshot, StudioApi } from "@design-studio/editor-engine";
import { AnimatePresence, motion } from "motion/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { CommandLine } from "../ui/CopyButton";
import { CheckIcon } from "../ui/icons";
import { focusRoving, rovingIndex } from "../ui/modal";
import { AGENT_SERVER_COMMAND, type AgentInfo, agentStatus, agentStatusText, OMP_INSTALL_COMMAND } from "./agentModel";
import "./agent.css";

interface AgentPickerProps {
	studio: StudioApi;
	snapshot: AgentSnapshot;
	selectedId: string | null;
	onSelect(id: string): void;
	/** Agent settings: offer a "Switch to …" button for a ready agent that isn't running. */
	allowSwitch?: boolean;
	/** id of the visible heading that names the group. */
	labelledBy: string;
	/** Columns of the card grid, for arrow-key navigation. */
	columns?: number;
}

const listVariants = { hidden: {}, show: { transition: { staggerChildren: 0.02 } } };
const itemVariants = {
	hidden: { opacity: 0, y: 4 },
	show: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.2, 0, 0, 1] as const } },
};

/** Agent cards with live status, plus the setup for the selected one (install steps, API key). */
export function AgentPicker({ studio, snapshot, selectedId, onSelect, allowSwitch = false, labelledBy, columns = 2 }: AgentPickerProps) {
	const ringId = useId();
	const groupRef = useRef<HTMLDivElement>(null);
	const { agents } = snapshot;

	if (snapshot.connection !== "online") return <ConnectionNotice connection={snapshot.connection} />;
	if (agents.length === 0) return <NoAgents studio={studio} snapshot={snapshot} />;

	const selected = agents.find((a) => a.id === selectedId) ?? null;
	const focusIndex = Math.max(
		0,
		agents.findIndex((a) => a.id === selectedId),
	);

	const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
		const next = rovingIndex(e, index, agents.length, columns);
		if (next === null) return;
		e.preventDefault();
		onSelect(agents[next].id);
		focusRoving(groupRef.current, next);
	};

	return (
		<div className="vm-agent-picker">
			<motion.div
				ref={groupRef}
				role="radiogroup"
				aria-labelledby={labelledBy}
				className="vm-agent-grid"
				style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
				variants={listVariants}
				initial="hidden"
				animate="show"
			>
				{agents.map((info, i) => (
					<AgentCard
						key={info.id}
						info={info}
						running={snapshot.agent?.id === info.id}
						selected={info.id === selectedId}
						tabbable={i === focusIndex}
						starting={snapshot.pending === "agent" && info.id === selectedId && snapshot.agent?.id !== info.id}
						ringId={ringId}
						onSelect={() => onSelect(info.id)}
						onKeyDown={(e) => onKeyDown(e, i)}
					/>
				))}
				<motion.div variants={itemVariants} className="vm-agent-card is-soon" aria-disabled="true">
					<span className="vm-agent-text">
						<span className="vm-agent-name">Your own agent (MCP)</span>
						<span className="vm-agent-desc">Coming soon: connect any MCP-capable agent to the studio's design tools.</span>
					</span>
				</motion.div>
			</motion.div>
			<AnimatePresence mode="wait" initial={false}>
				{selected && (
					<motion.div
						key={selected.id}
						className="vm-agent-detail-wrap"
						initial={{ opacity: 0, y: 6 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: -4 }}
						transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
					>
						<AgentDetail studio={studio} snapshot={snapshot} info={selected} allowSwitch={allowSwitch} />
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}

interface AgentCardProps {
	info: AgentInfo;
	running: boolean;
	selected: boolean;
	tabbable: boolean;
	starting: boolean;
	ringId: string;
	onSelect(): void;
	onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void;
}

function AgentCard({ info, running, selected, tabbable, starting, ringId, onSelect, onKeyDown }: AgentCardProps) {
	const status = agentStatus(info);
	return (
		<motion.button
			type="button"
			role="radio"
			aria-checked={selected}
			tabIndex={tabbable ? 0 : -1}
			data-roving=""
			data-agent={info.id}
			className="vm-agent-card"
			variants={itemVariants}
			onClick={onSelect}
			onKeyDown={onKeyDown}
		>
			{selected && (
				<>
					<motion.span
						layoutId={ringId}
						className="vm-card-ring"
						aria-hidden="true"
						transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
					/>
					<span className="vm-card-check" aria-hidden="true">
						<CheckIcon size={12} strokeWidth={2.4} />
					</span>
				</>
			)}
			<span className="vm-agent-text">
				<span className="vm-agent-name">
					<span className="vm-ellipsis">{info.name}</span>
					{running && <span className="vm-tag is-live">In use</span>}
				</span>
				<span className="vm-agent-desc">{info.description}</span>
				<span className={`vm-status is-${starting ? "pending" : status}`}>
					{starting ? <span className="vm-spinner" aria-hidden="true" /> : <span className="vm-dot" aria-hidden="true" />}
					<span className="vm-ellipsis">{starting ? `Starting ${info.name}…` : agentStatusText(info)}</span>
				</span>
			</span>
		</motion.button>
	);
}

/** What the selected agent needs (or offers) under the cards. */
function AgentDetail({
	studio,
	snapshot,
	info,
	allowSwitch,
}: {
	studio: StudioApi;
	snapshot: AgentSnapshot;
	info: AgentInfo;
	allowSwitch: boolean;
}) {
	const running = snapshot.agent?.id === info.id;
	const switching = snapshot.pending === "agent";
	return (
		<div className="vm-agent-detail">
			{info.apiKey && <KeySection studio={studio} snapshot={snapshot} info={info} />}
			{!info.available && !info.apiKey && <InstallHelp studio={studio} snapshot={snapshot} info={info} />}
			{info.available && allowSwitch && !running && (
				<div className="vm-detail-row">
					<span className="vm-detail-text">{info.name} is ready. Switching ends the current chat.</span>
					<button type="button" className="vm-btn is-primary is-small" disabled={switching} onClick={() => studio.agent.setAgent(info.id)}>
						{switching ? <span className="vm-spinner" aria-hidden="true" /> : null}
						{switching ? "Switching…" : `Switch to ${info.name}`}
					</button>
				</div>
			)}
			{info.available && running && !info.apiKey && (
				<p className="vm-detail-text is-ok">
					{info.name} is running{snapshot.harness ? ` (${snapshot.harness})` : ""}.
				</p>
			)}
			{snapshot.error && snapshot.pending === null && !info.apiKey && (
				<p className="vm-inline-error" role="alert">
					{snapshot.error}
				</p>
			)}
		</div>
	);
}

const safeUrl = (url: string) => (/^https:\/\//i.test(url) ? url : null);

/** API key entry for agents that need one: save → pending → success (✓) or the error, replace, remove. */
function KeySection({ studio, snapshot, info }: { studio: StudioApi; snapshot: AgentSnapshot; info: AgentInfo }) {
	const inputId = useId();
	const noteId = useId();
	const [value, setValue] = useState("");
	const [editing, setEditing] = useState(false);
	const [phase, setPhase] = useState<"idle" | "saving" | "saved" | "error">("idle");
	const [message, setMessage] = useState("");
	const [confirmRemove, setConfirmRemove] = useState(false);
	const sent = useRef(false);
	const online = snapshot.connection === "online";
	const keyUrl = info.apiKey ? safeUrl(info.apiKey.url) : null;

	useEffect(() => {
		if (!sent.current || snapshot.pending === "api_key") return;
		sent.current = false;
		if (snapshot.error) {
			setPhase("error");
			setMessage(snapshot.error);
		} else if (info.available) {
			setPhase("saved");
			setEditing(false);
			setValue("");
		} else {
			setPhase("error");
			setMessage(info.detail || "That API key didn't work.");
		}
	}, [snapshot.pending, snapshot.error, info.available, info.detail]);

	const save = () => {
		const key = value.trim();
		if (!key) {
			setPhase("error");
			setMessage("Paste your Anthropic API key first.");
			return;
		}
		if (key.length > 512) {
			setPhase("error");
			setMessage("That doesn't look like an API key (it's too long).");
			return;
		}
		sent.current = true;
		setPhase("saving");
		setMessage("");
		studio.agent.setApiKey("anthropic", key);
	};

	const remove = () => {
		setConfirmRemove(false);
		setPhase("idle");
		studio.agent.setApiKey("anthropic", null);
	};

	const showField = !info.available || editing || phase === "saving";
	const rejected = !info.available && info.apiKey?.set && phase !== "saving";

	if (!showField) {
		return (
			<div className="vm-key-saved">
				<motion.span
					className="vm-key-check"
					initial={phase === "saved" ? { opacity: 0 } : false}
					animate={{ opacity: 1 }}
					transition={{ duration: 0.18 }}
					aria-hidden="true"
				>
					<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
						<title>Saved</title>
						<motion.path
							d="M5 12.5l4.2 4.2L19 7"
							initial={phase === "saved" ? { pathLength: 0 } : false}
							animate={{ pathLength: 1 }}
							transition={{ duration: 0.35, delay: 0.1 }}
						/>
					</svg>
				</motion.span>
				<span className="vm-detail-text" role="status">
					{phase === "saved" ? `Key saved. ${info.name} is ready.` : "API key saved on this computer."}
				</span>
				<span className="vm-key-actions">
					{confirmRemove ? (
						<>
							<span className="vm-detail-text">Remove the saved key?</span>
							<button type="button" className="vm-btn is-danger is-small" onClick={remove}>
								Remove
							</button>
							<button type="button" className="vm-btn is-ghost is-small" onClick={() => setConfirmRemove(false)}>
								Cancel
							</button>
						</>
					) : (
						<>
							<button type="button" className="vm-btn is-ghost is-small" onClick={() => setEditing(true)} disabled={!online}>
								Replace key
							</button>
							<button type="button" className="vm-btn is-ghost is-small" onClick={() => setConfirmRemove(true)} disabled={!online}>
								Remove
							</button>
						</>
					)}
				</span>
			</div>
		);
	}

	return (
		<div className="vm-key">
			{rejected && phase !== "error" && (
				<p className="vm-inline-error" role="alert">
					{info.detail || "The saved API key was rejected."} Paste a new one.
				</p>
			)}
			<div className="vm-key-head">
				<label htmlFor={inputId} className="vm-label">
					Anthropic API key
				</label>
				{keyUrl && (
					<a className="vm-link" href={keyUrl} target="_blank" rel="noopener noreferrer">
						Get a key
					</a>
				)}
			</div>
			<div className="vm-key-row">
				<input
					id={inputId}
					className="vm-input is-mono"
					type="password"
					autoComplete="off"
					spellCheck={false}
					placeholder="sk-ant-…"
					aria-describedby={noteId}
					aria-invalid={phase === "error"}
					value={value}
					disabled={phase === "saving"}
					onChange={(e) => {
						setValue(e.target.value);
						if (phase === "error") setPhase("idle");
					}}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							e.stopPropagation();
							save();
						}
					}}
				/>
				<button type="button" className="vm-btn is-primary" onClick={save} disabled={phase === "saving" || !online}>
					{phase === "saving" && <span className="vm-spinner" aria-hidden="true" />}
					{phase === "saving" ? "Checking…" : "Save key"}
				</button>
				{editing && phase !== "saving" && (
					<button
						type="button"
						className="vm-btn is-ghost"
						onClick={() => {
							setEditing(false);
							setPhase("idle");
							setValue("");
						}}
					>
						Cancel
					</button>
				)}
			</div>
			<p id={noteId} className="vm-hint">
				Saved only on this computer, never in the browser.
			</p>
			<AnimatePresence>
				{phase === "error" && message && (
					<motion.p
						className="vm-inline-error"
						role="alert"
						initial={{ opacity: 0, y: -4 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0 }}
					>
						{message}
					</motion.p>
				)}
			</AnimatePresence>
			<span className="vm-sr-only" aria-live="polite">
				{phase === "saving" ? "Checking the key…" : ""}
			</span>
		</div>
	);
}

/** "Check again" with a short busy state until the server answers (or a few seconds pass). */
function CheckAgain({ studio, snapshot }: { studio: StudioApi; snapshot: AgentSnapshot }) {
	const [checking, setChecking] = useState(false);
	const agents = snapshot.agents;
	const seen = useRef(agents);
	useEffect(() => {
		if (seen.current !== agents) {
			seen.current = agents;
			setChecking(false);
		}
	}, [agents]);
	useEffect(() => {
		if (!checking) return;
		const t = window.setTimeout(() => setChecking(false), 4000);
		return () => window.clearTimeout(t);
	}, [checking]);
	return (
		<button
			type="button"
			className="vm-btn is-secondary is-small"
			disabled={checking || snapshot.connection !== "online"}
			onClick={() => {
				setChecking(true);
				studio.agent.refresh();
			}}
		>
			{checking && <span className="vm-spinner" aria-hidden="true" />}
			{checking ? "Checking…" : "Check again"}
		</button>
	);
}

function InstallHelp({ studio, snapshot, info }: { studio: StudioApi; snapshot: AgentSnapshot; info: AgentInfo }) {
	if (info.id !== "omp") {
		return (
			<div className="vm-detail-row">
				<span className="vm-detail-text">{info.detail || `${info.name} isn't ready yet.`}</span>
				<CheckAgain studio={studio} snapshot={snapshot} />
			</div>
		);
	}
	return (
		<div className="vm-install">
			<p className="vm-detail-text">{info.detail ? `${info.detail}. ` : ""}Set up omp in a terminal, then check again.</p>
			<ol className="vm-steps">
				<li>
					<span className="vm-step-label">Install omp</span>
					<CommandLine command={OMP_INSTALL_COMMAND} />
				</li>
				<li>
					<span className="vm-step-label">
						Start it once and log in with <code>/login</code>
					</span>
					<CommandLine command="omp" />
				</li>
				<li>
					<span className="vm-step-label">Come back here</span>
					<CheckAgain studio={studio} snapshot={snapshot} />
				</li>
			</ol>
		</div>
	);
}

function NoAgents({ studio, snapshot }: { studio: StudioApi; snapshot: AgentSnapshot }) {
	return (
		<div className="vm-notice">
			<div className="vm-notice-body">
				<p className="vm-notice-title">No agents found</p>
				<p className="vm-detail-text">The agent server is running but doesn't know any agents. Update the studio, then check again.</p>
				<CheckAgain studio={studio} snapshot={snapshot} />
			</div>
		</div>
	);
}

/** What to do when the agent server can't be used: connecting, offline (how to start it), incompatible. */
export function ConnectionNotice({ connection }: { connection: AgentSnapshot["connection"] }) {
	if (connection === "connecting") {
		return (
			<div className="vm-notice" data-connection="connecting">
				<div className="vm-notice-body">
					<p className="vm-notice-title">
						<span className="vm-spinner" aria-hidden="true" /> Connecting to the agent server…
					</p>
					<p className="vm-detail-text">This takes a moment after the studio starts.</p>
				</div>
			</div>
		);
	}
	if (connection === "incompatible") {
		return (
			<div className="vm-notice is-danger" data-connection="incompatible" role="alert">
				<div className="vm-notice-body">
					<p className="vm-notice-title">The agent server needs a restart</p>
					<p className="vm-detail-text">
						It runs a different version than this studio, so they can't talk. Stop it and start it again from this project:
					</p>
					<CommandLine command={AGENT_SERVER_COMMAND} />
				</div>
			</div>
		);
	}
	return (
		<div className="vm-notice" data-connection="offline">
			<div className="vm-notice-body">
				<p className="vm-notice-title">The agent server isn't running</p>
				<p className="vm-detail-text">
					Agents run on your machine through a small local server. Start it from the project folder; this screen updates by itself once it's
					up.
				</p>
				<CommandLine command={AGENT_SERVER_COMMAND} />
			</div>
		</div>
	);
}
