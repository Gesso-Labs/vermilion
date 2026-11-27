"use client";

import type { BrandKit } from "@design-studio/editor-engine";
import { motion, useReducedMotion } from "motion/react";
import { type CSSProperties, type Ref, useEffect, useRef, useState } from "react";
import "./preview-mock.css";
import { type Format, paletteRoles } from "./formats";

type CssVars = CSSProperties & { [key: `--${string}`]: string | number };

export interface Flight {
	x: number;
	y: number;
	scale: number;
}

interface PreviewProps {
	format: Format;
	brand: BrandKit;
	/** "omp · Sonnet 4.5 · Balanced", shown as a pill on the stage. */
	agentLabel: string | null;
	agentState: "online" | "offline" | "pending";
	cardRef: Ref<HTMLDivElement>;
	/** Set on "Create my design": the card flies to the canvas, then onFlightDone. */
	flight: Flight | null;
	onFlightDone(): void;
	/** Show a real agent-made design instead of the live mock (steps before the user picks a format). */
	example?: boolean;
}

/** A design the agent made from a single prompt (examples/designs/01-nike-react-gato.studio.json). */
const EXAMPLE = { src: "/onboarding/example-nike-react-gato.webp", width: 1080, height: 1350, name: "Nike React Gato" } as const;

const CAPTION_SPACE = 56;

/** The live preview: a mock design in the chosen format, colors, fonts and logo, on a canvas-like stage. */
export function Preview({ format, brand, agentLabel, agentState, cardRef, flight, onFlightDone, example = false }: PreviewProps) {
	const stageRef = useRef<HTMLDivElement>(null);
	const reduce = useReducedMotion();
	const [stage, setStage] = useState<{ width: number; height: number } | null>(null);

	useEffect(() => {
		const el = stageRef.current;
		if (!el) return;
		const update = () => setStage({ width: el.clientWidth, height: el.clientHeight });
		update();
		const ro = new ResizeObserver(update);
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const pad = stage && stage.width < 520 ? 20 : 44;
	const availW = Math.max(40, (stage?.width ?? 480) - pad * 2);
	const pillSpace = agentLabel ? 36 : 0;
	const availH = Math.max(40, (stage?.height ?? 600) - pad * 2 - CAPTION_SPACE - pillSpace);
	const shown = example ? EXAMPLE : format;
	const scale = Math.min(availW / shown.width, availH / shown.height);
	const cardW = Math.round(shown.width * scale);
	const cardH = Math.round(shown.height * scale);

	const roles = paletteRoles(brand.colors);
	const vars: CssVars = {
		"--mk-bg": roles.background,
		"--mk-ink": roles.text,
		"--mk-p": roles.primary,
		"--mk-s": roles.secondary,
		"--mk-on-p": roles.onPrimary,
		"--mk-head": brand.headingFont ? `"${brand.headingFont}"` : "var(--font-display)",
		"--mk-body": brand.bodyFont ? `"${brand.bodyFont}"` : "var(--font-ui)",
	};

	const spring = reduce ? { duration: 0 } : { duration: 0.2, ease: [0.2, 0, 0, 1] as const };
	return (
		<section className="ob-preview" aria-label="Live preview">
			<div className="ob-stage" ref={stageRef}>
				{agentLabel && (
					<motion.div
						className="ob-agent-pill"
						data-state={agentState}
						initial={{ opacity: 0, y: -6 }}
						animate={{ opacity: flight ? 0 : 1, y: 0 }}
						transition={{ duration: 0.25 }}
					>
						<span className="vm-badge-dot" aria-hidden="true" />
						<span className="vm-ellipsis">{agentLabel}</span>
					</motion.div>
				)}
				<div className="ob-card-slot" style={{ paddingBottom: CAPTION_SPACE, paddingTop: pillSpace }}>
					<motion.div
						className="ob-flyer"
						initial={false}
						animate={flight ? { x: flight.x, y: flight.y, scale: flight.scale, opacity: [1, 1, 0] } : { x: 0, y: 0, scale: 1, opacity: 1 }}
						transition={
							flight
								? reduce
									? { duration: 0.3 }
									: { duration: 0.62, ease: [0.65, 0, 0.35, 1], opacity: { duration: 0.62, times: [0, 0.75, 1] } }
								: { duration: 0 }
						}
						onAnimationComplete={() => {
							if (flight) onFlightDone();
						}}
					>
						<motion.div
							ref={cardRef}
							className="ob-card"
							data-testid="onboarding-preview"
							data-format={format.id}
							data-aspect={(format.width / format.height).toFixed(3)}
							initial={false}
							animate={{ width: cardW, height: cardH }}
							transition={stage ? spring : { duration: 0 }}
							style={vars}
						>
							{example ? (
								// biome-ignore lint/performance/noImgElement: a static example image needs no Next.js optimisation
								<img
									className="ob-example"
									src={EXAMPLE.src}
									alt={`${EXAMPLE.name}: an ad the agent designed from one prompt`}
									draggable={false}
								/>
							) : (
								<Mock format={format} brand={brand} />
							)}
						</motion.div>
					</motion.div>
				</div>
				<motion.div className="ob-caption" animate={{ opacity: flight ? 0 : 1 }} aria-live="polite">
					{example ? (
						<>
							<span className="ob-caption-main">Made by the agent from one prompt</span>
							<span className="ob-caption-fonts">
								{EXAMPLE.name} · {`${EXAMPLE.width} × ${EXAMPLE.height}`}
							</span>
						</>
					) : (
						<>
							<span className="ob-caption-main">
								{format.name} <span className="ob-caption-dim">{`${format.width} × ${format.height}`}</span>
							</span>
							<span className="ob-caption-fonts">
								{brand.headingFont ?? "Default"} / {brand.bodyFont ?? "Default"}
							</span>
						</>
					)}
				</motion.div>
			</div>
		</section>
	);
}

function Logo({ brand }: { brand: BrandKit }) {
	if (brand.logo) {
		// biome-ignore lint/performance/noImgElement: a user-uploaded data URL; Next.js image optimisation doesn't apply
		return <img className="mk-logo-img" src={brand.logo.dataUrl} alt="" />;
	}
	return <span className="mk-logo">{(brand.name.trim() || "V").slice(0, 1).toUpperCase()}</span>;
}

/** A tasteful stand-in design; its layout adapts to the format family and orientation. */
function Mock({ format, brand }: { format: Format; brand: BrandKit }) {
	const name = brand.name.trim() || "Northwind";
	const orientation = format.width / format.height > 1.2 ? "landscape" : format.width / format.height < 0.85 ? "portrait" : "square";

	if (format.kind === "app") {
		return (
			<div className="mk mk-app">
				<div className="mk-statusbar">
					<span>9:41</span>
					<span className="mk-status-icons" />
				</div>
				<div className="mk-app-head">
					<Logo brand={brand} />
					<span className="mk-brand">{name}</span>
				</div>
				<h3 className="mk-title">{format.headline}</h3>
				<p className="mk-body">{format.body}</p>
				<div className="mk-app-card">
					<span className="mk-app-card-kicker">Today</span>
					<span className="mk-app-card-title">Morning focus</span>
					<span className="mk-cta is-inverse">{format.cta}</span>
				</div>
				<div className="mk-rows">
					{[0, 1, 2].map((i) => (
						<div key={i} className="mk-row">
							<span className="mk-row-dot" />
							<span className="mk-row-lines">
								<span />
								<span />
							</span>
						</div>
					))}
				</div>
				<div className="mk-tabbar">
					{[0, 1, 2, 3].map((i) => (
						<span key={i} className={i === 0 ? "is-on" : undefined} />
					))}
				</div>
			</div>
		);
	}

	if (format.kind === "web") {
		return (
			<div className="mk mk-web">
				<div className="mk-nav">
					<span className="mk-nav-brand">
						<Logo brand={brand} />
						<span className="mk-brand">{name}</span>
					</span>
					<span className="mk-nav-links">
						<span />
						<span />
						<span />
					</span>
					<span className="mk-cta is-small">{format.cta}</span>
				</div>
				<div className="mk-web-hero">
					<div className="mk-copy">
						<h3 className="mk-title">{format.headline}</h3>
						<p className="mk-body">{format.body}</p>
						<span className="mk-cta-row">
							<span className="mk-cta">{format.cta}</span>
							<span className="mk-cta is-ghost">See how</span>
						</span>
					</div>
					<div className="mk-web-art">
						<span className="mk-window">
							<span className="mk-window-bar" />
							<span className="mk-window-block is-p" />
							<span className="mk-window-block is-s" />
							<span className="mk-window-block" />
						</span>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className={`mk mk-${orientation}`} data-kind={format.kind}>
			<div className="mk-art" aria-hidden="true">
				<span className="mk-sun" />
				<span className="mk-slab" />
				<span className="mk-ring" />
			</div>
			<div className="mk-top">
				<Logo brand={brand} />
				<span className="mk-brand">{name}</span>
				<span className="mk-meta">{format.kind === "slide" ? "01 / 12" : "2026"}</span>
			</div>
			<div className="mk-copy">
				<span className="mk-kicker">{format.kind === "poster" ? "Live music" : format.kind === "slide" ? "Board update" : "New"}</span>
				<h3 className="mk-title">{format.headline}</h3>
				<p className="mk-body">{format.body}</p>
				<span className="mk-cta">{format.cta}</span>
			</div>
		</div>
	);
}
