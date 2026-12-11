"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ReactNode, useCallback, useEffect, useRef } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export interface ImageSequenceScrubProps {
	/** Frame URL pattern with `{frame}` for the 1-based frame number, e.g. "/sequences/can/frame-{frame}.webp". */
	src: string;
	/** Number of frames. */
	frameCount: number;
	/** Digits of the frame number, zero-padded (3 → 001). Default 3. */
	pad?: number;
	/** Scroll distance of the whole sequence, in viewport heights. Default 3. */
	scrollLength?: number;
	/** "cover" fills the screen (crops), "contain" shows the whole frame. Default "cover". */
	fit?: "cover" | "contain";
	/** Overlay content (copy) on the pinned canvas. */
	children?: ReactNode;
	className?: string;
	/** Describes what the sequence shows (the canvas is an image to assistive tech). */
	label: string;
}

const frameUrl = (src: string, i: number, pad: number) => src.replace("{frame}", String(i + 1).padStart(pad, "0"));

/**
 * Apple-style scroll sequence: a pinned canvas draws frame N of a pre-rendered image sequence as you scroll, for
 * perfectly smooth "video" scrubbing in both directions. Frames load progressively (first, last, then every 8th,
 * then the rest) and the nearest loaded frame is drawn meanwhile. Under reduced motion: one still frame, no pin.
 */
export function ImageSequenceScrub({
	src,
	frameCount,
	pad = 3,
	scrollLength = 3,
	fit = "cover",
	children,
	className = "",
	label,
}: ImageSequenceScrubProps) {
	const root = useRef<HTMLElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const frames = useRef<(HTMLImageElement | null)[]>([]);
	const current = useRef(0);

	const draw = useCallback(
		(index: number) => {
			const c = canvas.current;
			const ctx = c?.getContext("2d");
			if (!c || !ctx) return;
			// The nearest frame that has loaded.
			let img: HTMLImageElement | null = null;
			for (let d = 0; d < frameCount && !img; d++) img = frames.current[index - d] ?? frames.current[index + d] ?? null;
			if (!img) return;
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const w = Math.round(c.clientWidth * dpr);
			const h = Math.round(c.clientHeight * dpr);
			if (c.width !== w || c.height !== h) {
				c.width = w;
				c.height = h;
			}
			const scale = (fit === "cover" ? Math.max : Math.min)(w / img.naturalWidth, h / img.naturalHeight);
			const dw = img.naturalWidth * scale;
			const dh = img.naturalHeight * scale;
			ctx.clearRect(0, 0, w, h);
			ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
		},
		[frameCount, fit],
	);

	// Progressive loading: a coarse pass first so scrubbing works early, then fill in.
	useEffect(() => {
		let cancelled = false;
		frames.current = new Array(frameCount).fill(null);
		const order = [0, frameCount - 1];
		for (let step = 8; step >= 1; step = step === 1 ? 0 : Math.floor(step / 2)) {
			for (let i = 0; i < frameCount; i += step) if (!order.includes(i)) order.push(i);
		}
		const load = (i: number) =>
			new Promise<void>((resolve) => {
				const img = new Image();
				img.decoding = "async";
				img.onload = () => {
					if (!cancelled) {
						frames.current[i] = img;
						if (Math.abs(i - current.current) < 8) draw(current.current);
					}
					resolve();
				};
				img.onerror = () => resolve();
				img.src = frameUrl(src, i, pad);
			});
		void (async () => {
			// Six requests at a time.
			for (let at = 0; at < order.length && !cancelled; at += 6) await Promise.all(order.slice(at, at + 6).map(load));
		})();
		const onResize = () => draw(current.current);
		window.addEventListener("resize", onResize);
		return () => {
			cancelled = true;
			window.removeEventListener("resize", onResize);
		};
	}, [src, frameCount, pad, draw]);

	useGSAP(
		() => {
			const section = root.current;
			if (!section) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				const state = { frame: 0 };
				gsap.to(state, {
					frame: frameCount - 1,
					ease: "none",
					snap: "frame",
					onUpdate: () => {
						current.current = Math.round(state.frame);
						draw(current.current);
					},
					scrollTrigger: {
						trigger: section,
						start: "top top",
						end: () => `+=${window.innerHeight * scrollLength}`,
						pin: true,
						scrub: 0.3,
						invalidateOnRefresh: true,
					},
				});
			});
			mm.add("(prefers-reduced-motion: reduce)", () => {
				current.current = Math.floor(frameCount / 2);
				draw(current.current);
			});
			return () => mm.revert();
		},
		{ scope: root, dependencies: [frameCount, scrollLength, draw] },
	);

	return (
		<section ref={root} className={`relative h-dvh overflow-hidden ${className}`}>
			<canvas ref={canvas} role="img" aria-label={label} className="absolute inset-0 size-full" />
			<div className="relative h-full">{children}</div>
		</section>
	);
}
