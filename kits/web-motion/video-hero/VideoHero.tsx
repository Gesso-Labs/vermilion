"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

export interface VideoHeroProps {
	/** MP4 (H.264) URL under public/, e.g. "/videos/hero.mp4". */
	src: string;
	/** Poster image URL: shown before the video plays and under reduced motion. */
	poster: string;
	/** "loop": autoplay muted loop (default). "scroll": the scroll position scrubs the video through its length. */
	mode?: "loop" | "scroll";
	/** For "scroll": how many viewport heights of scrolling play the whole video. Default 3. */
	scrollLength?: number;
	/** Darken the video for legible text: 0–1. Default 0.35. */
	overlay?: number;
	/** Content over the video (headline, CTA). */
	children?: ReactNode;
	className?: string;
}

/**
 * A full-screen video hero: the poster paints first, the video loads only near the viewport, plays muted and inline,
 * pauses off-screen, and stays a still poster under reduced motion. In "scroll" mode the section is
 * tall and sticky, and the scroll drives the video's time (keyframe-dense video recommended).
 */
export function VideoHero({ src, poster, mode = "loop", scrollLength = 3, overlay = 0.35, children, className = "" }: VideoHeroProps) {
	const section = useRef<HTMLElement>(null);
	const video = useRef<HTMLVideoElement>(null);
	const [load, setLoad] = useState(false);

	useEffect(() => {
		const el = section.current;
		const v = video.current;
		if (!el || !v) return;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		if (reduce) return;
		const io = new IntersectionObserver(
			([entry]) => {
				if (!entry) return;
				if (entry.isIntersecting) setLoad(true);
				if (mode === "loop") {
					if (entry.isIntersecting) void v.play().catch(() => {});
					else v.pause();
				}
			},
			{ rootMargin: "50% 0px" },
		);
		io.observe(el);
		if (mode !== "scroll") return () => io.disconnect();

		// Scroll mode: seek toward the scroll position, eased, once per frame.
		let frame = 0;
		let current = 0;
		const tick = () => {
			const rect = el.getBoundingClientRect();
			const total = rect.height - window.innerHeight;
			const progress = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
			if (v.duration) {
				const target = progress * v.duration;
				current += (target - current) * 0.2;
				if (Math.abs(v.currentTime - current) > 1 / 60) v.currentTime = current;
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => {
			io.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [mode]);

	const scroll = mode === "scroll";
	return (
		<section ref={section} className={`relative ${className}`} style={scroll ? { height: `${scrollLength * 100 + 100}dvh` } : undefined}>
			<div className={`${scroll ? "sticky top-0" : "relative"} h-dvh w-full overflow-hidden`}>
				<video
					ref={video}
					className="absolute inset-0 size-full object-cover"
					poster={poster}
					muted
					playsInline
					loop={!scroll}
					autoPlay={!scroll}
					preload={load ? "auto" : "none"}
					// Set once near the viewport: the browser loads it then (and never under reduced motion).
					src={load ? src : undefined}
				/>
				<div className="absolute inset-0 bg-black" style={{ opacity: overlay }} aria-hidden="true" />
				<div className="relative flex h-full flex-col">{children}</div>
			</div>
		</section>
	);
}
