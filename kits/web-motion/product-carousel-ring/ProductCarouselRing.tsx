"use client";

import { type ReactNode, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from "react";

export interface RingItem {
	/** Stable key. */
	id: string;
	/** What sits on the ring: usually a transparent next/image product shot. */
	content: ReactNode;
	/** Name read out and shown for the front item. */
	label: string;
	/** Background colour of the whole carousel while this item is in front (crossfades). */
	background?: string;
	/** Text colour while this item is in front. */
	ink?: string;
}

export interface ProductCarouselRingProps {
	items: RingItem[];
	/** Ring radius in % of the container's width and height: [horizontal, vertical]. Default [34, 22] (seen from above at an angle). */
	radius?: [number, number];
	/** Scale of the item furthest back, relative to the front one (1). Default 0.45. */
	backScale?: number;
	/** Item width in % of the container width. Default 26. */
	itemWidth?: number;
	/** Autoplay step in ms (0 = off). Default 2600. Paused on hover, focus, drag, off-screen and under reduced motion. */
	interval?: number;
	/** Seconds one step takes. Default 0.9. */
	duration?: number;
	/** Extra content (title, CTA) rendered over the ring; gets the front item's ink colour. */
	children?: ReactNode;
	className?: string;
	/** Accessible name of the carousel. */
	label?: string;
}

const TAU = Math.PI * 2;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/**
 * A ring of products that turns one step at a time: the front item is big and centred at the bottom, the others
 * shrink and fade toward the back. Autoplays, can be dragged (with inertia and snapping), and steps with the arrow
 * keys or the buttons. The background and ink crossfade to the front item's colours.
 */
export function ProductCarouselRing({
	items,
	radius = [34, 22],
	backScale = 0.45,
	itemWidth = 26,
	interval = 2600,
	duration = 0.9,
	children,
	className = "",
	label = "Products",
}: ProductCarouselRingProps) {
	const root = useRef<HTMLDivElement>(null);
	const nodes = useRef<(HTMLElement | null)[]>([]);
	/** Ring position in items (fractional while moving): item i is in front at position i. */
	const position = useRef(0);
	const tween = useRef<{ from: number; to: number; start: number; ms: number } | null>(null);
	const drag = useRef<{ x: number; at: number; velocity: number; last: number } | null>(null);
	const paused = useRef(false);
	const [front, setFront] = useState(0);
	const n = items.length;

	const layout = useCallback(() => {
		const width = root.current?.clientWidth ?? 0;
		const height = root.current?.clientHeight ?? 0;
		nodes.current.forEach((node, i) => {
			if (!node) return;
			// Angle 0 = front (bottom centre); positive turns clockwise seen from above.
			const angle = ((i - position.current) / n) * TAU;
			const depth = (Math.cos(angle) + 1) / 2; // 1 front … 0 back
			const x = Math.sin(angle) * (radius[0] / 100) * width;
			const y = Math.cos(angle) * (radius[1] / 100) * height;
			const scale = backScale + (1 - backScale) * depth;
			node.style.transform = `translate3d(calc(-50% + ${x.toFixed(1)}px), calc(-50% + ${y.toFixed(1)}px), 0) scale(${scale.toFixed(3)})`;
			node.style.zIndex = String(Math.round(depth * 100));
			node.style.opacity = String(0.35 + 0.65 * depth);
		});
	}, [n, radius, backScale]);

	const goTo = useCallback(
		(target: number, ms = duration * 1000) => {
			const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			tween.current = { from: position.current, to: target, start: performance.now(), ms: reduce ? 0 : ms };
			setFront(wrap(Math.round(target), n));
		},
		[duration, n],
	);

	// One rAF loop: tweens, drag inertia and layout. Idle frames cost nothing but the check.
	useEffect(() => {
		let frame = 0;
		const loop = (now: number) => {
			const t = tween.current;
			if (t) {
				const p = t.ms === 0 ? 1 : Math.min(1, (now - t.start) / t.ms);
				position.current = t.from + (t.to - t.from) * easeInOut(p);
				if (p === 1) tween.current = null;
				layout();
			}
			frame = requestAnimationFrame(loop);
		};
		layout();
		frame = requestAnimationFrame(loop);
		const observer = new ResizeObserver(layout);
		if (root.current) observer.observe(root.current);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [layout]);

	// Autoplay while visible, not hovered/focused/dragged, and motion is welcome.
	useEffect(() => {
		const el = root.current;
		if (!el || !interval || n < 2) return;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
		let visible = true;
		const io = new IntersectionObserver(([entry]) => {
			visible = entry?.isIntersecting ?? false;
		});
		io.observe(el);
		const timer = window.setInterval(() => {
			if (!visible || paused.current || drag.current || reduce.matches || document.hidden) return;
			goTo(Math.round(tween.current?.to ?? position.current) + 1);
		}, interval);
		return () => {
			io.disconnect();
			window.clearInterval(timer);
		};
	}, [interval, n, goTo]);

	const step = (delta: number) => goTo(Math.round(tween.current?.to ?? position.current) + delta);

	const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) return;
		e.currentTarget.setPointerCapture(e.pointerId);
		tween.current = null;
		drag.current = { x: e.clientX, at: position.current, velocity: 0, last: performance.now() };
	};
	const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d) return;
		const width = root.current?.clientWidth ?? 1;
		// A drag across the ring's diameter turns it half a turn.
		const next = d.at - ((e.clientX - d.x) / (width * (radius[0] / 50))) * (n / 2);
		const now = performance.now();
		d.velocity = (next - position.current) / Math.max(1, now - d.last);
		d.last = now;
		position.current = next;
		layout();
	};
	const onPointerUp = () => {
		const d = drag.current;
		if (!d) return;
		drag.current = null;
		// Inertia: carry on in the throw's direction, then snap to the nearest item.
		goTo(Math.round(position.current + d.velocity * 250), duration * 700);
	};

	const active = items[front];
	return (
		<section
			aria-roledescription="carousel"
			aria-label={label}
			className={`relative overflow-hidden transition-colors duration-700 ${className}`}
			style={{ backgroundColor: active?.background, color: active?.ink }}
			onPointerEnter={() => (paused.current = true)}
			onPointerLeave={() => (paused.current = false)}
			onFocus={() => (paused.current = true)}
			onBlur={() => (paused.current = false)}
			onKeyDown={(e) => {
				if (e.key === "ArrowRight") step(1);
				else if (e.key === "ArrowLeft") step(-1);
			}}
		>
			<div
				ref={root}
				className="absolute inset-0 cursor-grab touch-pan-y select-none active:cursor-grabbing"
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerUp}
				onPointerCancel={onPointerUp}
			>
				{items.map((item, i) => (
					<figure
						key={item.id}
						ref={(node) => {
							nodes.current[i] = node;
						}}
						aria-label={`${i + 1} of ${n}: ${item.label}`}
						aria-hidden={i !== front}
						className="pointer-events-none absolute left-1/2 top-1/2 will-change-transform [&_img]:pointer-events-none"
						style={{ width: `${itemWidth}%` }}
					>
						{item.content}
					</figure>
				))}
			</div>
			<div className="pointer-events-none relative z-[200] h-full">{children}</div>
			<div className="absolute bottom-6 right-6 z-[201] flex gap-2">
				<button
					type="button"
					onClick={() => step(-1)}
					aria-label="Previous"
					className="grid size-11 place-items-center rounded-full border border-current/40"
				>
					←
				</button>
				<button
					type="button"
					onClick={() => step(1)}
					aria-label="Next"
					className="grid size-11 place-items-center rounded-full border border-current/40"
				>
					→
				</button>
			</div>
			<p className="sr-only" aria-live="polite">
				{active?.label}
			</p>
		</section>
	);
}
