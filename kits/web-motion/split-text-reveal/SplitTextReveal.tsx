"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ElementType, useRef } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export interface SplitTextRevealProps {
	/** The text. Line breaks ("\n") are kept as forced breaks. */
	text: string;
	/** Element to render. Default "h2". */
	as?: ElementType;
	/** Unit that animates: whole lines (masked slide up), words, or characters. Default "words". */
	by?: "lines" | "words" | "chars";
	/** Seconds between units. Default 0.04 (chars 0.02). */
	stagger?: number;
	/** Seconds per unit. Default 0.9. */
	duration?: number;
	/** Start on scroll into view (default) or right after mount (hero headlines). */
	trigger?: "scroll" | "load";
	/** Delay in seconds (for "load"). Default 0. */
	delay?: number;
	/** Scrub with the scroll instead of playing once. Default false. */
	scrub?: boolean;
	className?: string;
}

/**
 * Reveals a headline by lines, words or characters: each piece slides up out of a mask (overflow clip), staggered.
 * The text is split at render time (no SplitText plugin, no DOM rewriting), so server and client markup match and
 * screen readers get the whole sentence from `aria-label`. Lines are measured after fonts load and on resize.
 */
export function SplitTextReveal({
	text,
	as: Tag = "h2",
	by = "words",
	stagger,
	duration = 0.9,
	trigger = "scroll",
	delay = 0,
	scrub = false,
	className = "",
}: SplitTextRevealProps) {
	const root = useRef<HTMLElement>(null);
	const lines = text.split("\n");

	useGSAP(
		() => {
			const el = root.current;
			if (!el) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				let pieces = gsap.utils.toArray<HTMLElement>("[data-piece]", el);
				let tl: gsap.core.Timeline | null = null;
				const build = () => {
					tl?.scrollTrigger?.kill();
					tl?.kill();
					if (by === "lines") pieces = groupLines(el);
					gsap.set(pieces, { yPercent: 110, rotate: by === "chars" ? 0 : 4 });
					tl = gsap.timeline({
						delay: trigger === "load" ? delay : 0,
						scrollTrigger: trigger === "scroll" ? { trigger: el, start: "top 85%", end: "top 40%", scrub: scrub ? 0.5 : false } : undefined,
					});
					tl.to(pieces, {
						yPercent: 0,
						rotate: 0,
						duration,
						ease: "expo.out",
						// Lines: every word of a line starts together, lines one after another.
						stagger:
							by === "lines"
								? (_: number, target: HTMLElement) => Number(target.dataset.line ?? 0) * (stagger ?? 0.12)
								: (stagger ?? (by === "chars" ? 0.02 : 0.04)),
					});
				};
				build();
				// Line breaks depend on the font and the width: regroup after fonts load and on resize.
				let width = el.clientWidth;
				const ro = new ResizeObserver(() => {
					if (by !== "lines" || el.clientWidth === width) return;
					width = el.clientWidth;
					build();
					tl?.progress(1);
				});
				ro.observe(el);
				if (by === "lines") void document.fonts.ready.then(build);
				return () => {
					ro.disconnect();
					tl?.scrollTrigger?.kill();
					tl?.kill();
				};
			});
			return () => mm.revert();
		},
		{ scope: root, dependencies: [text, by, trigger, scrub] },
	);

	return (
		<Tag ref={root} aria-label={text} className={className}>
			{lines.map((line, li) => (
				<span key={`${li}-${line}`} aria-hidden="true" className="block">
					{line.split(" ").map((word, wi) => (
						<span key={`${wi}-${word}`} className="inline-block overflow-hidden pb-[0.1em] -mb-[0.1em] align-top" data-word>
							{by === "chars" ? (
								[...word].map((char, ci) => (
									<span key={`${ci}-${char}`} data-piece className="inline-block will-change-transform">
										{char}
									</span>
								))
							) : (
								<span data-piece className="inline-block will-change-transform">
									{word}
								</span>
							)}
							{wi < line.split(" ").length - 1 ? "\u00a0" : null}
						</span>
					))}
				</span>
			))}
		</Tag>
	);
}

/** For "lines": every word piece, tagged with the index of the line it wrapped onto (by its offsetTop). */
function groupLines(el: HTMLElement): HTMLElement[] {
	const pieces: HTMLElement[] = [];
	const tops: number[] = [];
	for (const word of el.querySelectorAll<HTMLElement>("[data-word]")) {
		const piece = word.querySelector<HTMLElement>("[data-piece]");
		if (!piece) continue;
		const top = Math.round(word.offsetTop);
		if (!tops.includes(top)) tops.push(top);
		piece.dataset.line = String(tops.indexOf(top));
		pieces.push(piece);
	}
	return pieces;
}
