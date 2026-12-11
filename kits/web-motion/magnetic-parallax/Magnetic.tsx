"use client";

import { type ReactNode, useEffect, useRef } from "react";

export interface MagneticProps {
	children: ReactNode;
	/** How far the element follows the pointer, as a share of the pointer's offset (0–1). Default 0.35. */
	strength?: number;
	/** Extra distance in px around the element where the pull starts. Default 40. */
	radius?: number;
	className?: string;
}

/**
 * Wraps a button or link so it leans toward the pointer when it comes close and springs back when it leaves, the
 * "magnetic" CTA of award sites. Mouse only (no effect on touch or under reduced motion); transforms only.
 */
export function Magnetic({ children, strength = 0.35, radius = 40, className = "" }: MagneticProps) {
	const el = useRef<HTMLSpanElement>(null);

	useEffect(() => {
		const node = el.current;
		if (!node) return;
		if (!window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return;
		let frame = 0;
		const target = { x: 0, y: 0 };
		const pos = { x: 0, y: 0 };
		const animate = () => {
			pos.x += (target.x - pos.x) * 0.18;
			pos.y += (target.y - pos.y) * 0.18;
			node.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
			frame = Math.abs(target.x - pos.x) + Math.abs(target.y - pos.y) > 0.1 ? requestAnimationFrame(animate) : 0;
		};
		const move = (e: PointerEvent) => {
			const r = node.getBoundingClientRect();
			const dx = e.clientX - (r.left + r.width / 2);
			const dy = e.clientY - (r.top + r.height / 2);
			const near = Math.abs(dx) < r.width / 2 + radius && Math.abs(dy) < r.height / 2 + radius;
			target.x = near ? dx * strength : 0;
			target.y = near ? dy * strength : 0;
			if (!frame) frame = requestAnimationFrame(animate);
		};
		window.addEventListener("pointermove", move, { passive: true });
		return () => {
			window.removeEventListener("pointermove", move);
			cancelAnimationFrame(frame);
			node.style.transform = "";
		};
	}, [strength, radius]);

	return (
		<span ref={el} className={`inline-block will-change-transform ${className}`}>
			{children}
		</span>
	);
}
