"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ReactNode, useRef } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export interface HorizontalScrollGalleryProps {
	/** The panels, laid out in a row (images, cards, full-screen chapters). */
	children: ReactNode;
	/** Content above the row that stays while it moves (a title). */
	header?: ReactNode;
	/** Seconds the movement lags behind the scroll. Default 0.5. */
	smoothing?: number;
	/** Gap between panels in px. Default 24. */
	gap?: number;
	className?: string;
	label?: string;
}

/**
 * Vertical scroll moves a row of panels sideways: the section pins and its track slides left by exactly its overflow,
 * so the last panel ends flush with the right edge. Under reduced motion it's a native horizontally scrollable row.
 */
export function HorizontalScrollGallery({
	children,
	header,
	smoothing = 0.5,
	gap = 24,
	className = "",
	label = "Gallery",
}: HorizontalScrollGalleryProps) {
	const root = useRef<HTMLElement>(null);
	const track = useRef<HTMLDivElement>(null);

	useGSAP(
		() => {
			const section = root.current;
			const row = track.current;
			if (!section || !row) return;
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				const distance = () => Math.max(0, row.scrollWidth - row.clientWidth);
				gsap.to(row, {
					x: () => -distance(),
					ease: "none",
					scrollTrigger: {
						trigger: section,
						start: "top top",
						end: () => `+=${distance()}`,
						pin: true,
						scrub: smoothing || true,
						anticipatePin: 1,
						invalidateOnRefresh: true,
					},
				});
			});
			return () => mm.revert();
		},
		{ scope: root, dependencies: [smoothing] },
	);

	return (
		<section ref={root} aria-label={label} className={`relative flex h-dvh flex-col justify-center overflow-hidden ${className}`}>
			{header}
			<div
				ref={track}
				className="flex w-full items-center will-change-transform motion-reduce:overflow-x-auto motion-reduce:snap-x motion-reduce:snap-mandatory [&>*]:shrink-0 motion-reduce:[&>*]:snap-start"
				style={{ gap }}
			>
				{children}
			</div>
		</section>
	);
}
