"use client";

import type { BrandKit, StudioApi } from "@design-studio/editor-engine";
import { AnimatePresence, MotionConfig, motion, useIsPresent, useReducedMotion } from "motion/react";
import { type KeyboardEvent, type ReactNode, type SyntheticEvent, useEffect, useId, useRef, useState } from "react";
import { AgentPicker } from "../agent/AgentPicker";
import { defaultAgentId, EFFORTS, effortOf, shortModelName } from "../agent/agentModel";
import { EffortControl, ModelPicker } from "../agent/ModelControls";
import { VermilionMark } from "../brand/VermilionMark";
import { useAgentSnapshot, useBrandKit } from "../engine/StudioEngine";
import { ArrowLeftIcon, ArrowRightIcon, CloseIcon } from "../ui/icons";
import { focusOnMount, useModal } from "../ui/modal";
import { useMediaQuery } from "../ui/useMediaQuery";
import { BrandStep } from "./BrandStep";
import { FormatStep } from "./FormatStep";
import { CUSTOM_FORMAT_ID, FORMATS, normalizeHex, PALETTES, parseDimension, resolveFormat } from "./formats";
import { type Flight, Preview } from "./Preview";
import { PromptStep, suggestPrompt } from "./PromptStep";
import { markOnboardingDone } from "./persistence";
import "../agent/agent.css";
import "./onboarding.css";

/** The saved kit holds colors as the engine normalised them (lowercase); edit them in the "#RRGGBB" form the swatches use. */
function draftFrom(kit: BrandKit): BrandKit {
	return { ...kit, colors: kit.colors.map((c) => normalizeHex(c) ?? c) };
}

type PromptImage = NonNullable<Parameters<StudioApi["agent"]["prompt"]>[1]>[number];

const STEPS = [
	{ label: "Welcome", title: "" },
	{ label: "Agent", title: "Choose your agent" },
	{ label: "Model", title: "Model and effort" },
	{ label: "Format", title: "What are you making?" },
	{ label: "Brand", title: "Your brand" },
	{ label: "Design", title: "Your first design" },
] as const;
const LAST = STEPS.length - 1;

const EASE_OUT = [0.2, 0, 0, 1] as const;

function defaultBrand(fonts: readonly string[]): BrandKit {
	const pick = (names: string[]) => names.find((n) => fonts.includes(n)) ?? fonts[0] ?? null;
	return {
		name: "",
		colors: [...PALETTES[0].colors],
		headingFont: pick(["Space Grotesk", "Montserrat", "Poppins"]),
		bodyFont: pick(["Inter", "Roboto", "Lato"]),
		logo: null,
	};
}

/** The logo as a prompt attachment; SVGs are rasterised because models only take bitmaps. */
async function logoAttachment(dataUrl: string): Promise<PromptImage | null> {
	const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
	if (!m) return null;
	if (m[1] !== "image/svg+xml") return { mimeType: m[1], data: m[2] };
	const img = new Image();
	img.src = dataUrl;
	await img.decode();
	const scale = 1024 / Math.max(img.naturalWidth || 1024, img.naturalHeight || 1024);
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round((img.naturalWidth || 1024) * scale));
	canvas.height = Math.max(1, Math.round((img.naturalHeight || 1024) * scale));
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
	const png = canvas.toDataURL("image/png");
	return { mimeType: "image/png", data: png.slice(png.indexOf(",") + 1) };
}

function nextFrame(): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	requestAnimationFrame(() => resolve());
	return promise;
}

interface OnboardingProps {
	studio: StudioApi;
	/** `handoff` is true after "Create my design" (the agent panel should take focus). */
	onClose(handoff: boolean): void;
}

/** First-run setup: agent, model, format, brand and the first prompt, with a live preview. */
export function Onboarding({ studio, onClose }: OnboardingProps) {
	const snapshot = useAgentSnapshot() ?? studio.agent.getSnapshot();
	const savedBrand = useBrandKit();
	const reduce = useReducedMotion();
	const narrow = useMediaQuery("(max-width: 899px)");
	const rootRef = useRef<HTMLDivElement>(null);
	const cardRef = useRef<HTMLDivElement>(null);
	const closeRef = useRef<HTMLButtonElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const present = useIsPresent();
	useModal(rootRef, present);

	const headingId = useId();
	const modelLabelId = useId();
	const effortLabelId = useId();

	const [step, setStep] = useState(0);
	const [direction, setDirection] = useState(1);
	const [visited, setVisited] = useState(0);
	const [agentId, setAgentId] = useState<string | null>(() => defaultAgentId(snapshot));
	const [formatId, setFormatId] = useState(FORMATS[0].id);
	const [custom, setCustom] = useState({ width: "1080", height: "1080" });
	const [brand, setBrand] = useState<BrandKit>(() => (savedBrand ? draftFrom(savedBrand) : defaultBrand(studio.fonts)));
	const brandTouched = useRef(false);
	const [brandSkipped, setBrandSkipped] = useState(false);
	const [prompt, setPrompt] = useState<string | null>(null);
	const [confirmClose, setConfirmClose] = useState(false);
	const [flight, setFlight] = useState<Flight | null>(null);
	const [handingOff, setHandingOff] = useState(false);
	const [submitError, setSubmitError] = useState<string | null>(null);
	const [announcement, setAnnouncement] = useState("");

	// The saved kit may load after onboarding opens; adopt it unless the user already started editing.
	useEffect(() => {
		if (savedBrand && !brandTouched.current) setBrand(draftFrom(savedBrand));
	}, [savedBrand]);

	// Agents arrive once the server answers; preselect the running (or first ready) one.
	const firstAgent = defaultAgentId(snapshot);
	useEffect(() => {
		setAgentId((id) => (id && snapshot.agents.some((a) => a.id === id) ? id : firstAgent));
	}, [firstAgent, snapshot.agents]);

	const format = resolveFormat(formatId, custom);
	const formatValid = formatId !== CUSTOM_FORMAT_ID || (parseDimension(custom.width) !== null && parseDimension(custom.height) !== null);
	const kit = brandSkipped ? null : brand;
	const promptText = prompt ?? suggestPrompt(format, kit);
	const online = snapshot.connection === "online";
	const selectedAgent = snapshot.agents.find((a) => a.id === agentId) ?? null;
	const agentReady = online && !!selectedAgent?.available;
	const running = online && snapshot.agent !== null && snapshot.pending !== "agent";

	const effort = effortOf(snapshot.thinkingLevels, snapshot.thinking);
	const agentLabel = !online
		? snapshot.connection === "connecting"
			? "Connecting to agents…"
			: "No agent connected"
		: snapshot.agent && (step < 2 ? snapshot.agent.id === agentId : true)
			? [snapshot.agent.name, shortModelName(snapshot), effort ? EFFORTS.find((e) => e.id === effort)?.label : null]
					.filter(Boolean)
					.join(" · ")
			: selectedAgent
				? `${selectedAgent.name}${selectedAgent.available ? "" : " · not ready"}`
				: null;

	const go = (next: number) => {
		const target = Math.max(0, Math.min(LAST, next));
		setDirection(target >= step ? 1 : -1);
		setStep(target);
		setVisited((v) => Math.max(v, target));
		setAnnouncement(target === 0 ? "Welcome" : `Step ${target} of ${LAST}: ${STEPS[target].title}`);
	};

	const finishWithoutHandoff = () => {
		markOnboardingDone();
		onClose(false);
	};

	const create = async () => {
		if (handingOff || !formatValid) return;
		setSubmitError(null);
		const text = promptText.trim();
		let images: PromptImage[] = [];
		try {
			if (kit) studio.brand.set({ ...kit, name: kit.name.trim() });
			if (kit?.logo && running) {
				const image = await logoAttachment(kit.logo.dataUrl);
				if (image) images = [image];
			}
		} catch (err) {
			setSubmitError(err instanceof Error ? err.message : "Your brand couldn't be saved.");
			return;
		}
		setHandingOff(true);
		const from = cardRef.current?.getBoundingClientRect() ?? null;
		const name = kit?.name.trim() ? `${kit.name.trim()} · ${format.name}` : format.name;
		studio.document.newArtboard({ width: format.width, height: format.height, name });
		studio.agent.open();
		if (running && text) studio.agent.prompt(text, images);
		markOnboardingDone();
		setAnnouncement(running ? "Your agent is designing. Opening the studio." : "Opening the studio.");

		// Let the studio lay out the new artboard and the agent panel before measuring where to fly.
		await nextFrame();
		await nextFrame();
		const art = document.getElementById("artboard")?.getBoundingClientRect();
		const viewport = document.getElementById("viewport")?.getBoundingClientRect();
		let target: { x: number; y: number; width: number } | null = null;
		if (art && art.width > 4) target = { x: art.left + art.width / 2, y: art.top + art.height / 2, width: art.width };
		else if (viewport)
			target = { x: viewport.left + viewport.width / 2, y: viewport.top + viewport.height / 2, width: viewport.width * 0.5 };
		if (!from || !target || from.width === 0) {
			onClose(true);
			return;
		}
		setFlight({
			x: target.x - (from.left + from.width / 2),
			y: target.y - (from.top + from.height / 2),
			scale: target.width / from.width,
		});
	};

	const primary = () => {
		switch (step) {
			case 0:
				go(1);
				return;
			case 1:
				if (!agentReady || !agentId) return;
				if (snapshot.agent?.id !== agentId) studio.agent.setAgent(agentId);
				go(2);
				return;
			case 2:
				go(3);
				return;
			case 3:
				if (formatValid) go(4);
				return;
			case 4:
				setBrandSkipped(false);
				go(5);
				return;
			default:
				void create();
		}
	};

	const canContinue = step === 1 ? agentReady : step === 3 ? formatValid : step === LAST ? !handingOff && formatValid : true;

	const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
		// Keep the studio's own shortcuts (tools, delete, undo…) from firing behind the onboarding.
		e.stopPropagation();
		if (handingOff) return;
		if (e.key === "Escape") {
			e.preventDefault();
			if (confirmClose) {
				setConfirmClose(false);
				closeRef.current?.focus();
			} else if (step > 0) go(step - 1);
			else setConfirmClose(true);
			return;
		}
		if (e.key !== "Enter" || e.shiftKey || e.altKey || confirmClose || !(e.target instanceof Element)) return;
		if (e.target.closest("textarea")) {
			if (e.ctrlKey || e.metaKey) {
				e.preventDefault();
				primary();
			}
			return;
		}
		if (
			e.target.closest('a, button:not([role="radio"]), select, [role="combobox"], [role="option"], input[type="file"], input[type="color"]')
		)
			return;
		e.preventDefault();
		if (canContinue) primary();
	};
	const stop = (e: SyntheticEvent) => e.stopPropagation();

	const stepVariants = {
		enter: (dir: number) => ({ opacity: 0, x: reduce ? 0 : dir * 8 }),
		center: { opacity: 1, x: 0, transition: { duration: 0.16, ease: EASE_OUT } },
		exit: (dir: number) => ({ opacity: 0, x: reduce ? 0 : dir * -8, transition: { duration: 0.12, ease: EASE_OUT } }),
	};

	let content: ReactNode;
	switch (step) {
		case 0:
			content = <Welcome headingId={headingId} onStart={() => go(1)} onSkip={finishWithoutHandoff} />;
			break;
		case 1:
			content = (
				<>
					<StepHeader
						id={headingId}
						step={1}
						lead="Vermilion works with the coding agent you already use. It runs on your machine, with your account."
					>
						{STEPS[1].title}
					</StepHeader>
					<AgentPicker
						studio={studio}
						snapshot={snapshot}
						selectedId={agentId}
						onSelect={setAgentId}
						labelledBy={headingId}
						columns={narrow ? 1 : 2}
					/>
				</>
			);
			break;
		case 2:
			content = (
				<>
					<StepHeader
						id={headingId}
						step={2}
						lead="Pick the model your agent designs with, and how long it thinks. You can change both any time."
					>
						{STEPS[2].title}
					</StepHeader>
					<div className="ob-stack">
						<div className="ob-field">
							<span className="vm-label" id={modelLabelId}>
								Model
							</span>
							<ModelPicker studio={studio} snapshot={snapshot} labelledBy={modelLabelId} />
						</div>
						<div className="ob-field">
							<span className="vm-label" id={effortLabelId}>
								Effort
							</span>
							<EffortControl studio={studio} snapshot={snapshot} labelledBy={effortLabelId} />
						</div>
					</div>
				</>
			);
			break;
		case 3:
			content = (
				<>
					<StepHeader id={headingId} step={3} lead="Choose a canvas. The preview morphs to the exact proportions.">
						{STEPS[3].title}
					</StepHeader>
					<FormatStep
						formatId={formatId}
						custom={custom}
						onFormat={setFormatId}
						onCustom={setCustom}
						labelledBy={headingId}
						columns={narrow ? 2 : 3}
					/>
				</>
			);
			break;
		case 4:
			content = (
				<>
					<StepHeader id={headingId} step={4} lead="Your agent designs on-brand from the first draft. Everything here is optional.">
						{STEPS[4].title}
					</StepHeader>
					<BrandStep
						brand={brand}
						fonts={studio.fonts}
						onChange={(b) => {
							brandTouched.current = true;
							setBrand(b);
						}}
					/>
				</>
			);
			break;
		default:
			content = (
				<>
					<StepHeader id={headingId} step={5} lead="Say what you want; your agent drafts it, looks at the render and refines it.">
						{STEPS[5].title}
					</StepHeader>
					<PromptStep
						format={format}
						value={promptText}
						onChange={setPrompt}
						onChip={(s) => {
							const who = kit?.name.trim() ? ` for ${kit.name.trim()}` : "";
							const palette = kit ? ` Use the brand palette ${kit.colors.join(", ")}.` : "";
							setPrompt(`${s}${who}.${palette}`);
						}}
						agentReady={running}
						agentName={snapshot.agent?.name ?? null}
						error={submitError}
					/>
				</>
			);
	}

	const secondary =
		step === 1 && !agentReady
			? { label: "Set up later", onClick: () => go(3) }
			: step === 4
				? {
						label: "Skip for now",
						onClick: () => {
							setBrandSkipped(true);
							go(5);
						},
					}
				: null;

	return (
		<MotionConfig reducedMotion="user">
			<motion.div
				ref={rootRef}
				className="ob-root"
				role="dialog"
				aria-modal="true"
				aria-labelledby={headingId}
				data-testid="onboarding"
				data-step={step}
				data-handoff={handingOff || undefined}
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				exit={{ opacity: 0, transition: { duration: handingOff ? 0.1 : 0.22 } }}
				transition={{ duration: 0.3 }}
				onKeyDown={onKeyDown}
				onKeyUp={stop}
				onPaste={stop}
				onCopy={stop}
				onCut={stop}
			>
				<motion.div
					className="ob-backdrop"
					aria-hidden="true"
					animate={{ opacity: handingOff ? 0 : 1 }}
					transition={{ duration: handingOff ? 0.4 : 0.16, ease: EASE_OUT }}
				/>
				<motion.div
					className="ob-shell"
					initial={{ opacity: 0, y: reduce ? 0 : 8 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.16, ease: EASE_OUT }}
				>
					<motion.div
						className="ob-shell-bg"
						aria-hidden="true"
						animate={{ opacity: handingOff ? 0 : 1 }}
						transition={{ duration: 0.35 }}
					/>
					<motion.header
						className="ob-header"
						animate={{ opacity: handingOff ? 0 : 1 }}
						transition={{ duration: 0.2 }}
						inert={confirmClose}
					>
						<span className="ob-wordmark">Vermilion</span>
						<Rail step={step} visited={visited} onJump={go} />
						<button
							ref={closeRef}
							type="button"
							className="vm-icon-btn"
							aria-label="Close setup"
							onClick={() => (step === 0 ? finishWithoutHandoff() : setConfirmClose(true))}
						>
							<CloseIcon size={16} />
						</button>
					</motion.header>
					<div className="ob-body" inert={confirmClose || handingOff}>
						<motion.section
							className="ob-content"
							aria-label="Setup"
							animate={{ opacity: handingOff ? 0 : 1, x: handingOff && !reduce ? -16 : 0 }}
							transition={{ duration: 0.25, ease: EASE_OUT }}
						>
							<div className="ob-scroll" ref={scrollRef}>
								<AnimatePresence mode="wait" custom={direction} initial={false} onExitComplete={() => scrollRef.current?.scrollTo(0, 0)}>
									<motion.div
										key={step}
										className={step === 0 ? "ob-step is-welcome" : "ob-step"}
										custom={direction}
										variants={stepVariants}
										initial="enter"
										animate="center"
										exit="exit"
									>
										{content}
									</motion.div>
								</AnimatePresence>
							</div>
							{step > 0 && (
								<footer className="ob-footer">
									<button type="button" className="vm-btn is-ghost" onClick={() => go(step - 1)}>
										<ArrowLeftIcon size={15} /> Back
									</button>
									<span className="ob-footer-spacer" />
									{secondary && (
										<button type="button" className="vm-btn is-ghost" onClick={secondary.onClick}>
											{secondary.label}
										</button>
									)}
									{step === LAST ? (
										<button type="button" className="vm-btn is-hero" disabled={!canContinue} onClick={() => void create()}>
											Create my design
										</button>
									) : (
										<button type="button" className="vm-btn is-primary" disabled={!canContinue} onClick={primary} aria-keyshortcuts="Enter">
											Continue <ArrowRightIcon size={16} />
										</button>
									)}
								</footer>
							)}
						</motion.section>
						<Preview
							format={format}
							brand={kit ?? defaultBrand(studio.fonts)}
							agentLabel={agentLabel}
							agentState={!online ? "offline" : snapshot.pending === "agent" || !selectedAgent?.available ? "pending" : "online"}
							cardRef={cardRef}
							flight={flight}
							onFlightDone={() => onClose(true)}
							example={step < 3}
						/>
					</div>
					<AnimatePresence>
						{confirmClose && (
							<CloseConfirm
								onLeave={finishWithoutHandoff}
								onStay={() => {
									setConfirmClose(false);
									closeRef.current?.focus();
								}}
							/>
						)}
					</AnimatePresence>
				</motion.div>
				<div className="vm-sr-only" aria-live="polite" aria-atomic="true">
					{announcement}
				</div>
			</motion.div>
		</MotionConfig>
	);
}

function StepHeader({ id, step, lead, children }: { id: string; step: number; lead: string; children: ReactNode }) {
	return (
		<header className="ob-step-head">
			<p className="ob-eyebrow">
				Step {step} of {LAST}
			</p>
			<h2 id={id} className="ob-title" tabIndex={-1} ref={focusOnMount}>
				{children}
			</h2>
			<p className="ob-lead">{lead}</p>
		</header>
	);
}

const heroItem = {
	hidden: { opacity: 0, y: 6 },
	show: { opacity: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } },
};

function Welcome({ headingId, onStart, onSkip }: { headingId: string; onStart(): void; onSkip(): void }) {
	return (
		<motion.div
			className="ob-welcome"
			initial="hidden"
			animate="show"
			variants={{ hidden: {}, show: { transition: { staggerChildren: 0.03, delayChildren: 0.1 } } }}
		>
			<div className="ob-welcome-mark">
				<VermilionMark size={32} intro />
			</div>
			<motion.h2 variants={heroItem} id={headingId} className="ob-hero-title" tabIndex={-1} ref={focusOnMount}>
				Design and build with an agent that sees what it makes.
			</motion.h2>
			<motion.p variants={heroItem} className="ob-hero-lead">
				Your own AI agent designs and builds right on your canvas. It looks at every result and refines it until it's right.
			</motion.p>
			<motion.div variants={heroItem} className="ob-hero-actions">
				<button type="button" className="vm-btn is-hero" onClick={onStart}>
					Get started <ArrowRightIcon size={16} />
				</button>
				<button type="button" className="vm-btn is-ghost" onClick={onSkip}>
					Skip setup
				</button>
			</motion.div>
			<motion.p variants={heroItem} className="ob-points">
				Bring your own agent · Everything is real code · Runs on your machine
			</motion.p>
		</motion.div>
	);
}

function Rail({ step, visited, onJump }: { step: number; visited: number; onJump(step: number): void }) {
	return (
		<nav className="ob-rail" aria-label="Setup progress" data-hidden={step === 0 || undefined}>
			<ol>
				{STEPS.slice(1).map((s, i) => {
					const n = i + 1;
					const state = n < step ? "done" : n === step ? "current" : "todo";
					return (
						<li key={s.label}>
							<button
								type="button"
								className="ob-rail-seg"
								data-state={state}
								aria-current={state === "current" ? "step" : undefined}
								disabled={n > visited || n === step}
								onClick={() => onJump(n)}
								aria-label={`Step ${n}: ${s.label}${state === "done" ? ", done" : ""}`}
								tabIndex={step === 0 ? -1 : undefined}
							>
								<span className="ob-rail-track">
									<motion.span
										className="ob-rail-fill"
										initial={false}
										animate={{ scaleX: state === "todo" ? 0 : 1 }}
										transition={{ duration: 0.16, ease: EASE_OUT }}
									/>
								</span>
								<span className="ob-rail-label">{s.label}</span>
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}

function CloseConfirm({ onLeave, onStay }: { onLeave(): void; onStay(): void }) {
	const titleId = useId();
	const bodyId = useId();
	return (
		<motion.div
			className="ob-confirm-layer"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			exit={{ opacity: 0 }}
			transition={{ duration: 0.16 }}
		>
			<motion.div
				role="alertdialog"
				aria-modal="true"
				aria-labelledby={titleId}
				aria-describedby={bodyId}
				className="ob-confirm"
				initial={{ opacity: 0, y: 8, scale: 0.98 }}
				animate={{ opacity: 1, y: 0, scale: 1 }}
				exit={{ opacity: 0, y: 4, scale: 0.98 }}
				transition={{ duration: 0.22, ease: EASE_OUT }}
			>
				<h2 id={titleId} className="ob-confirm-title">
					Leave setup?
				</h2>
				<p id={bodyId} className="vm-detail-text">
					The studio keeps its current settings. You can run setup again any time from Help › Run setup again.
				</p>
				<div className="ob-confirm-actions">
					<button type="button" className="vm-btn is-ghost" onClick={onLeave}>
						Leave setup
					</button>
					<button type="button" className="vm-btn is-primary" onClick={onStay} ref={focusOnMount}>
						Keep going
					</button>
				</div>
			</motion.div>
		</motion.div>
	);
}
