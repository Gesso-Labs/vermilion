"use client";

import { motion, useReducedMotion } from "motion/react";

/** The tile is a superellipse (|x|^5 + |y|^5 = 1), same as docs/brand/logo.svg. */
const TILE_PATH = (() => {
	const steps = 96;
	const points: string[] = [];
	for (let i = 0; i < steps; i++) {
		const t = (i / steps) * Math.PI * 2;
		const c = Math.cos(t);
		const s = Math.sin(t);
		const x = 256 + 256 * Math.sign(c) * Math.abs(c) ** 0.4;
		const y = 256 + 256 * Math.sign(s) * Math.abs(s) ** 0.4;
		points.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
	}
	return `M${points.join("L")}Z`;
})();

/** Same geometry as docs/brand/logo.svg. */
const CHEVRONS = ["M144 128L256 216L368 128", "M144 208L256 296L368 208", "M144 288L256 376L368 288"];

interface MarkProps {
	size: number;
	/** `tile`: white chevrons on the dark app-icon tile. `mono`: chevrons in currentColor, no tile (studio chrome). */
	tone?: "tile" | "mono";
	/** Chevrons fade in one after another. */
	intro?: boolean;
	className?: string;
}

/** The Vermilion mark: three chevrons. Decorative (aria-hidden). */
export function VermilionMark({ size, tone = "tile", intro = false, className }: MarkProps) {
	const reduce = useReducedMotion();
	const tile = tone === "tile";
	return (
		<svg className={className} width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
			{tile && <path d={TILE_PATH} fill="#111113" />}
			{CHEVRONS.map((d, i) => (
				<motion.path
					key={d}
					d={d}
					fill="none"
					stroke={tile ? "#FFFFFF" : "currentColor"}
					strokeWidth={tile ? 44 : 48}
					strokeLinecap="round"
					strokeLinejoin="miter"
					initial={intro ? { opacity: 0, y: reduce ? 0 : -12 } : false}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.2, ease: [0.2, 0, 0, 1], delay: intro ? 0.05 + 0.06 * i : 0 }}
				/>
			))}
			{tile && <path d={TILE_PATH} fill="none" stroke="#FFFFFF" strokeOpacity={0.1} strokeWidth={3} />}
		</svg>
	);
}
