"use client";

import { type ReactNode, useEffect, useRef } from "react";

export interface ParallaxLayer {
	/** The layer's content, absolutely positioned inside the stage by its own classes (e.g. a cut-out photo). */
	content: ReactNode;
	/** Depth: 0 stays still, 1 moves the most, negative moves the other way. */
	depth: number;
	/** Classes for the layer box (position, size, z-index). Default "absolute inset-0". */
	className?: string;
}

export interface ParallaxLayersProps {
	layers: ParallaxLayer[];
	/** Max pointer offset in px for depth 1. Default 30. */
	pointer?: number;
	/** Scroll parallax for depth 1, as a share of the scroll (0.3 = moves 30% slower/faster). Default 0.25. */
	scroll?: number;
	className?: string;
	children?: ReactNode;
}

/**
 * A stage of layers that drift with the pointer and the scroll by their depth: foreground props move more than the
 * background, which gives flat photos real depth. One rAF loop, eased, paused off-screen; no pointer effect on touch
 * and nothing moves under reduced motion.
 */
export function ParallaxLayers({ layers, pointer = 30, scroll = 0.25, className = "", children }: ParallaxLayersProps) {
	const root = useRef<HTMLDivElement>(null);
	const nodes = useRef<(HTMLDivElement | null)[]>([]);

	useEffect(() => {
		const stage = root.current;
		if (!stage || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
		const target = { x: 0, y: 0 };
		const eased = { x: 0, y: 0 };
		let visible = true;
		let frame = 0;
		const io = new IntersectionObserver(([entry]) => {
			visible = entry?.isIntersecting ?? true;
			if (visible && !frame) frame = requestAnimationFrame(tick);
		});
		io.observe(stage);
		const move = (e: PointerEvent) => {
			target.x = (e.clientX / window.innerWidth) * 2 - 1;
			target.y = (e.clientY / window.innerHeight) * 2 - 1;
		};
		if (fine) window.addEventListener("pointermove", move, { passive: true });
		function tick() {
			if (!visible || !stage) {
				frame = 0;
				return;
			}
			eased.x += (target.x - eased.x) * 0.08;
			eased.y += (target.y - eased.y) * 0.08;
			const rect = stage.getBoundingClientRect();
			const fromCentre = rect.top + rect.height / 2 - window.innerHeight / 2;
			nodes.current.forEach((node, i) => {
				const depth = layers[i]?.depth ?? 0;
				if (!node) return;
				const x = -eased.x * pointer * depth;
				const y = -eased.y * pointer * depth + fromCentre * scroll * depth;
				node.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
			});
			frame = requestAnimationFrame(tick);
		}
		frame = requestAnimationFrame(tick);
		return () => {
			io.disconnect();
			window.removeEventListener("pointermove", move);
			cancelAnimationFrame(frame);
		};
	}, [layers, pointer, scroll]);

	return (
		<div ref={root} className={`relative overflow-hidden ${className}`}>
			{layers.map((layer, i) => (
				<div
					key={i}
					ref={(node) => {
						nodes.current[i] = node;
					}}
					aria-hidden={i > 0 || undefined}
					className={`will-change-transform ${layer.className ?? "absolute inset-0"}`}
				>
					{layer.content}
				</div>
			))}
			{children}
		</div>
	);
}
