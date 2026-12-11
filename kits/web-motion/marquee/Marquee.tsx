"use client";

import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

export interface MarqueeProps {
	/** The items of one loop (quotes, logos, words). Rendered twice for a seamless loop. */
	items: ReactNode[];
	/** Pixels per second. Default 60. */
	speed?: number;
	/** Direction of travel. Default "left". */
	direction?: "left" | "right";
	/** Gap between items in px. Default 48. */
	gap?: number;
	/** Pause while hovered or focused. Default true. */
	pauseOnHover?: boolean;
	/** Fade the edges into the background. Default true. */
	fade?: boolean;
	className?: string;
	/** Accessible name of the list. */
	label?: string;
}

/**
 * An endless ticker: the items scroll sideways at a constant speed (CSS animation on the compositor), loop seamlessly
 * whatever their width, pause on hover or focus, and stop when off-screen. Under prefers-reduced-motion it becomes a
 * static row you can scroll by hand.
 */
export function Marquee({
	items,
	speed = 60,
	direction = "left",
	gap = 48,
	pauseOnHover = true,
	fade = true,
	className = "",
	label = "Highlights",
}: MarqueeProps) {
	const root = useRef<HTMLElement>(null);
	const track = useRef<HTMLDivElement>(null);
	const [seconds, setSeconds] = useState(0);
	const [visible, setVisible] = useState(true);

	useEffect(() => {
		const el = track.current;
		const host = root.current;
		if (!el || !host) return;
		// One copy's width (half the track) over the speed: the duration of one seamless loop.
		const measure = () => setSeconds(el.scrollWidth / 2 / speed);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(el);
		const io = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? true));
		io.observe(host);
		return () => {
			ro.disconnect();
			io.disconnect();
		};
	}, [speed]);

	const style = { "--marquee-gap": `${gap}px`, "--marquee-duration": `${seconds}s` } as CSSProperties;
	const mask = fade ? "[mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]" : "";
	return (
		<section ref={root} aria-label={label} className={`group overflow-hidden motion-reduce:overflow-x-auto ${mask} ${className}`}>
			<div
				ref={track}
				style={style}
				data-paused={!visible || seconds === 0 || undefined}
				className={`flex w-max gap-[var(--marquee-gap)] pr-[var(--marquee-gap)] [animation:marquee-${direction}_var(--marquee-duration)_linear_infinite] data-[paused]:[animation-play-state:paused] motion-reduce:[animation:none] ${pauseOnHover ? "group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]" : ""}`}
			>
				{[0, 1].map((copy) => (
					<ul
						key={copy}
						aria-hidden={copy === 1 || undefined}
						className={`flex shrink-0 items-center gap-[var(--marquee-gap)] ${copy === 1 ? "motion-reduce:hidden" : ""}`}
					>
						{items.map((item, i) => (
							<li key={i} className="shrink-0">
								{item}
							</li>
						))}
					</ul>
				))}
			</div>
			<style>{`@keyframes marquee-left{from{transform:translate3d(0,0,0)}to{transform:translate3d(-50%,0,0)}}@keyframes marquee-right{from{transform:translate3d(-50%,0,0)}to{transform:translate3d(0,0,0)}}`}</style>
		</section>
	);
}
