"use client";

import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SHOWCASE, type ShowcaseEntry, statLine, statRows } from "@/lib/showcase";
import { CloseIcon, ExternalLinkIcon, PlayIcon } from "../ui/icons";
import { focusOnMount, useModal } from "../ui/modal";
import { websiteChoiceId } from "./NewDesignDialog";
import { useWorkspace } from "./WorkspaceContext";

const EASE = "cubic-bezier(0.2, 0, 0, 1)";
/** The media's flight between its card and the dialog. */
const FLIGHT_MS = 320;

interface Opened {
	entry: ShowcaseEntry;
	/** Where the card's recording was, so the dialog picks it up from there. */
	startAt: number;
	/** The card's current frame (a data URL), the dialog's poster until its recording catches up. */
	frame: string | null;
	closing: boolean;
}

/** The frame a video shows, as a JPEG data URL (null before it has one). */
function frameOf(video: HTMLVideoElement | null): string | null {
	if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
	const canvas = document.createElement("canvas");
	canvas.width = video.videoWidth / 2;
	canvas.height = video.videoHeight / 2;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
	return canvas.toDataURL("image/jpeg", 0.85);
}

/** Websites Vermilion's agent built, as cards that play their screen recordings while on screen. A card opens its story. */
export function Showcase() {
	const { openDialog } = useWorkspace();
	const reduce = useReducedMotion() ?? false;
	const [opened, setOpened] = useState<Opened | null>(null);
	const media = useRef(new Map<string, HTMLElement>());
	// Runs once the dialog has unmounted and handed focus back, e.g. opening New design.
	const afterClose = useRef<(() => void) | null>(null);

	useEffect(() => {
		if (opened || !afterClose.current) return;
		const run = afterClose.current;
		afterClose.current = null;
		run();
	}, [opened]);

	const close = useCallback(() => setOpened((o) => (o && !o.closing ? { ...o, closing: true } : o)), []);
	const closed = useCallback(() => setOpened(null), []);
	const openedId = opened?.entry.id;
	const origin = useCallback(() => (openedId ? (media.current.get(openedId) ?? null) : null), [openedId]);

	return (
		<>
			<motion.ul
				className="sc-grid"
				data-testid="showcase"
				initial="hidden"
				whileInView="shown"
				viewport={{ once: true, amount: 0.2 }}
				variants={{ shown: { transition: { staggerChildren: 0.07 } } }}
			>
				{SHOWCASE.map((entry) => (
					<motion.li
						key={entry.id}
						className="sc-item"
						variants={{
							hidden: { opacity: 0, y: reduce ? 0 : 12 },
							shown: { opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.2, 0, 0, 1] } },
						}}
					>
						<ShowcaseCard
							entry={entry}
							reduce={reduce}
							paused={opened !== null && !opened.closing}
							mediaRef={(el) => {
								if (el) media.current.set(entry.id, el);
								else media.current.delete(entry.id);
							}}
							onOpen={(video) => setOpened({ entry, startAt: video?.currentTime ?? 0, frame: frameOf(video), closing: false })}
						/>
					</motion.li>
				))}
			</motion.ul>
			{opened &&
				createPortal(
					<ShowcaseDialog
						key={opened.entry.id}
						entry={opened.entry}
						startAt={opened.startAt}
						frame={opened.frame}
						reduce={reduce}
						closing={opened.closing}
						origin={origin}
						onClose={close}
						onClosed={closed}
						onBuild={() => {
							afterClose.current = () =>
								openDialog({ kind: "new-design", formatId: websiteChoiceId("blank"), prompt: opened.entry.prompt });
							setOpened(null);
						}}
					/>,
					document.body,
				)}
		</>
	);
}

interface CardProps {
	entry: ShowcaseEntry;
	reduce: boolean;
	/** The dialog is open: hold still. */
	paused: boolean;
	mediaRef(el: HTMLElement | null): void;
	onOpen(video: HTMLVideoElement | null): void;
}

/**
 * The recording loads once the card nears the viewport and plays only while it is on screen (the poster shows until
 * then). Under reduced motion it is the poster with a play button.
 */
function ShowcaseCard({ entry, reduce, paused, mediaRef, onOpen }: CardProps) {
	const titleId = useId();
	const descId = useId();
	const cardRef = useRef<HTMLButtonElement>(null);
	const videoRef = useRef<HTMLVideoElement>(null);
	const [near, setNear] = useState(false);
	const [visible, setVisible] = useState(false);
	const [playing, setPlaying] = useState(false);

	useEffect(() => {
		const card = cardRef.current;
		if (!card || reduce) return;
		// Home scrolls inside the shell's main column, not the window.
		const root = card.closest(".ws-main");
		const nearby = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				setNear(true);
				nearby.disconnect();
			},
			{ root, rootMargin: "400px 0px" },
		);
		const onScreen = new IntersectionObserver(
			(entries) => {
				for (const e of entries) setVisible(e.isIntersecting);
			},
			{ root, threshold: 0.35 },
		);
		nearby.observe(card);
		onScreen.observe(card);
		return () => {
			nearby.disconnect();
			onScreen.disconnect();
		};
	}, [reduce]);

	useEffect(() => {
		const video = videoRef.current;
		if (!video) return;
		if (near && visible && !paused) {
			// Rejects when a pause() interrupts it; the poster stays up until the next play.
			video.play().catch(() => undefined);
		} else video.pause();
	}, [near, visible, paused]);

	return (
		<button
			ref={cardRef}
			type="button"
			className="sc-card"
			data-showcase={entry.id}
			aria-haspopup="dialog"
			aria-labelledby={titleId}
			aria-describedby={descId}
			onClick={() => onOpen(videoRef.current)}
		>
			<span ref={mediaRef} className="sc-media">
				<Image className="sc-frame" src={entry.poster} alt="" width={entry.width} height={entry.height} unoptimized />
				{!reduce && (
					<video
						ref={videoRef}
						className="sc-frame sc-video"
						data-playing={playing ? "" : undefined}
						src={near ? entry.video : undefined}
						preload={near ? "auto" : "none"}
						muted
						loop
						playsInline
						onPlaying={() => setPlaying(true)}
					/>
				)}
				{reduce && (
					<span className="sc-play" aria-hidden="true">
						<PlayIcon size={16} />
					</span>
				)}
				<span className="sc-chip" aria-hidden="true">
					{statLine(entry)}
				</span>
			</span>
			<span className="sc-meta">
				<span className="sc-head">
					<span id={titleId} className="sc-title">
						{entry.title}
					</span>
					<span className="sc-kind">{entry.kind}</span>
				</span>
				<span id={descId} className="sc-desc">
					{entry.description}
				</span>
			</span>
		</button>
	);
}

interface DialogProps {
	entry: ShowcaseEntry;
	startAt: number;
	/** Poster until the recording has a frame (the card's, else the entry's poster). */
	frame: string | null;
	reduce: boolean;
	closing: boolean;
	/** The card's media, where the dialog's media flies from and back to. */
	origin(): HTMLElement | null;
	onClose(): void;
	/** The closing animation has finished. */
	onClosed(): void;
	onBuild(): void;
}

/** Transform that puts `media` over the card's media (both 16:10, so the scale is uniform). */
function overCard(media: HTMLElement, card: HTMLElement | null): string | null {
	if (!card) return null;
	const from = card.getBoundingClientRect();
	const to = media.getBoundingClientRect();
	if (from.width === 0 || to.width === 0) return null;
	return `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

/** The project's recording with controls, what the agent was asked, the run's numbers, its source and a way to start one. */
function ShowcaseDialog({ entry, startAt, frame, reduce, closing, origin, onClose, onClosed, onBuild }: DialogProps) {
	const titleId = useId();
	const descId = useId();
	const dialogRef = useRef<HTMLDivElement>(null);
	const scrimRef = useRef<HTMLButtonElement>(null);
	const surfaceRef = useRef<HTMLDivElement>(null);
	const mediaRef = useRef<HTMLDivElement>(null);
	const infoRef = useRef<HTMLDivElement>(null);
	const videoRef = useRef<HTMLVideoElement>(null);
	useModal(dialogRef, !closing);

	/** Media flies between the card and its place here; everything else fades (fades only under reduced motion). */
	const animate = useCallback(
		(direction: "in" | "out"): Animation[] => {
			const [scrim, surface, media, info] = [scrimRef.current, surfaceRef.current, mediaRef.current, infoRef.current];
			if (!scrim || !surface || !media || !info) return [];
			const out = direction === "out";
			const fade = (el: HTMLElement, ms: number, delay = 0, slide = 0) =>
				el.animate(
					[
						{ opacity: 0, transform: `translateY(${slide}px)` },
						{ opacity: 1, transform: "none" },
					],
					{ duration: ms, delay, easing: EASE, fill: "both", direction: out ? "reverse" : "normal" },
				);
			const flight = reduce ? null : overCard(media, origin());
			return [
				fade(scrim, 240),
				fade(surface, out ? 200 : 240),
				fade(info, out ? 140 : 240, out ? 0 : 100, reduce ? 0 : 8),
				flight
					? media.animate([{ transform: flight }, { transform: "none" }], {
							duration: FLIGHT_MS,
							easing: EASE,
							fill: "both",
							direction: out ? "reverse" : "normal",
						})
					: fade(media, 200),
			];
		},
		[origin, reduce],
	);

	// Measured before paint, so the media starts on the card.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only on open.
	useLayoutEffect(() => {
		const running = animate("in");
		return () => {
			for (const a of running) a.cancel();
		};
	}, []);

	useEffect(() => {
		if (!closing) return;
		// The card carries on from where the dialog's recording is.
		const cardVideo = origin()?.querySelector("video");
		if (cardVideo && videoRef.current) cardVideo.currentTime = videoRef.current.currentTime;
		Promise.all(animate("out").map((a) => a.finished)).then(onClosed, onClosed);
	}, [closing, animate, origin, onClosed]);

	const rows = statRows(entry);

	return (
		<div className="vm-dialog-layer sc-layer" data-closing={closing ? "" : undefined}>
			<button
				ref={scrimRef}
				type="button"
				className="vm-dialog-scrim"
				aria-label={`Close ${entry.title}`}
				tabIndex={-1}
				onClick={onClose}
			/>
			<div
				ref={dialogRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				aria-describedby={descId}
				className="sc-dialog"
				data-testid="showcase-dialog"
				onKeyDown={(e) => {
					if (e.key !== "Escape") return;
					e.preventDefault();
					e.stopPropagation();
					onClose();
				}}
			>
				<div ref={surfaceRef} className="sc-surface" />
				<div ref={mediaRef} className="sc-dialog-media">
					<video
						ref={videoRef}
						className="sc-dialog-video"
						src={entry.video}
						poster={frame ?? entry.poster}
						controls
						muted
						loop
						playsInline
						autoPlay={!reduce}
						preload="auto"
						aria-label={`Screen recording of ${entry.title}`}
						onLoadedMetadata={(e) => {
							e.currentTarget.currentTime = startAt;
						}}
					/>
				</div>
				<div ref={infoRef} className="sc-info">
					<header className="sc-info-head">
						<div>
							<p className="sc-kind">{entry.kind}</p>
							<h2 id={titleId} className="vm-dialog-title" tabIndex={-1} ref={focusOnMount}>
								{entry.title}
							</h2>
						</div>
						<button type="button" className="vm-icon-btn" onClick={onClose} aria-label="Close">
							<CloseIcon size={16} />
						</button>
					</header>
					<p id={descId} className="sc-info-desc">
						{entry.description}
					</p>
					<section className="sc-info-block" aria-label={entry.ask.label}>
						<h3 className="ws-group-label">{entry.ask.label}</h3>
						<p className="sc-ask">{entry.ask.text}</p>
					</section>
					<dl className="sc-stats">
						{rows.map((r) => (
							<div key={r.label} className="sc-stat">
								<dt>{r.label}</dt>
								<dd>{r.value}</dd>
							</div>
						))}
					</dl>
					<div className="sc-actions">
						<a className="vm-btn" href={entry.source} target="_blank" rel="noreferrer">
							<ExternalLinkIcon size={14} />
							View source
						</a>
						<button type="button" className="vm-btn is-primary" onClick={onBuild}>
							Build something like this
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}
