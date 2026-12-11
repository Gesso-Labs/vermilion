"use client";

import { type ReactNode, useEffect, useRef } from "react";

export interface DragSliderProps {
	/** The slides; each snaps to the start edge. Give them widths (e.g. w-[80vw] md:w-[28vw]). */
	children: ReactNode;
	/** Gap between slides in px. Default 16. */
	gap?: number;
	/** Show previous/next buttons. Default true. */
	controls?: boolean;
	className?: string;
	label?: string;
}

/**
 * A horizontal slider people drag with the mouse (with inertia and snapping to the nearest slide), swipe natively on
 * touch, scroll with a trackpad, or step with the buttons (keyboard users tab through the slides: native scrolling brings them into view). Built on native scrolling and CSS scroll
 * snap, so it stays accessible and smooth; the mouse drag only adds what browsers don't do for a mouse.
 */
export function DragSlider({ children, gap = 16, controls = true, className = "", label = "Slider" }: DragSliderProps) {
	const track = useRef<HTMLDivElement>(null);
	const drag = useRef<{ x: number; left: number; velocity: number; t: number; moved: boolean } | null>(null);
	const glide = useRef(0);

	const step = (dir: 1 | -1) => {
		const el = track.current;
		const first = el?.firstElementChild;
		if (!el || !(first instanceof HTMLElement)) return;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		el.scrollBy({ left: dir * (first.offsetWidth + gap), behavior: reduce ? "auto" : "smooth" });
	};

	// Mouse dragging (native listeners: the track stays a plain scroller to assistive tech).
	useEffect(() => {
		const el = track.current;
		if (!el) return;
		const onPointerDown = (e: PointerEvent) => {
			// Touch and pen scroll natively; only the mouse needs dragging.
			if (e.pointerType !== "mouse" || e.button !== 0 || !track.current) return;
			cancelAnimationFrame(glide.current);
			drag.current = { x: e.clientX, left: track.current.scrollLeft, velocity: 0, t: performance.now(), moved: false };
			track.current.style.scrollSnapType = "none";
			track.current.setPointerCapture(e.pointerId);
		};
		const onPointerMove = (e: PointerEvent) => {
			const d = drag.current;
			const el = track.current;
			if (!d || !el) return;
			const now = performance.now();
			const next = d.left - (e.clientX - d.x);
			d.velocity = (next - el.scrollLeft) / Math.max(1, now - d.t);
			d.t = now;
			if (Math.abs(e.clientX - d.x) > 4) d.moved = true;
			el.scrollLeft = next;
		};
		const onPointerUp = () => {
			const d = drag.current;
			const el = track.current;
			drag.current = null;
			if (!d || !el) return;
			const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
			let v = reduce ? 0 : d.velocity * 16; // px per frame
			const tick = () => {
				if (Math.abs(v) > 0.5) {
					el.scrollLeft += v;
					v *= 0.92;
					glide.current = requestAnimationFrame(tick);
					return;
				}
				// Inertia spent: let CSS snap pick the nearest slide.
				el.style.scrollSnapType = "";
			};
			tick();
			if (d.moved) {
				// A drag isn't a click on the slide's link.
				el.addEventListener("click", (ev) => ev.preventDefault(), { capture: true, once: true });
			}
		};

		el.addEventListener("pointerdown", onPointerDown);
		el.addEventListener("pointermove", onPointerMove);
		el.addEventListener("pointerup", onPointerUp);
		el.addEventListener("pointercancel", onPointerUp);
		return () => {
			el.removeEventListener("pointerdown", onPointerDown);
			el.removeEventListener("pointermove", onPointerMove);
			el.removeEventListener("pointerup", onPointerUp);
			el.removeEventListener("pointercancel", onPointerUp);
			cancelAnimationFrame(glide.current);
		};
	}, []);

	return (
		<section aria-label={label} className={`relative ${className}`}>
			<div
				ref={track}
				className="flex cursor-grab snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] select-none active:cursor-grabbing [&>*]:shrink-0 [&>*]:snap-start [&_img]:pointer-events-none"
				style={{ gap, scrollPaddingInline: "var(--slider-inset, 0px)", paddingInline: "var(--slider-inset, 0px)" }}
			>
				{children}
			</div>
			{controls && (
				<div className="mt-6 flex justify-end gap-2 px-[var(--slider-inset,0px)]">
					<button
						type="button"
						onClick={() => step(-1)}
						aria-label="Previous"
						className="grid size-11 place-items-center rounded-full border border-current/30"
					>
						←
					</button>
					<button
						type="button"
						onClick={() => step(1)}
						aria-label="Next"
						className="grid size-11 place-items-center rounded-full border border-current/30"
					>
						→
					</button>
				</div>
			)}
		</section>
	);
}
