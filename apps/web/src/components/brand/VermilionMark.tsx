"use client";

import { motion, useReducedMotion } from "motion/react";
import { useId } from "react";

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

const CHEVRONS = ["M144 144L256 232L368 144", "M144 208L256 296L368 208", "M144 272L256 360L368 272"];

interface MarkProps {
	size: number;
	/** `color`: the brand mark on its dark tile (welcome only). `mono`: chevrons in currentColor, no tile (studio chrome). */
	tone?: "color" | "mono";
	/** Chevrons fade in one after another. */
	intro?: boolean;
	className?: string;
}

/** The Vermilion mark: three chevrons. Decorative (aria-hidden). */
export function VermilionMark({ size, tone = "color", intro = false, className }: MarkProps) {
	const id = useId().replace(/:/g, "");
	const reduce = useReducedMotion();
	const mono = tone === "mono";
	const colors = mono ? ["currentColor", "currentColor", "currentColor"] : ["#FFB443", "#FF6B2C", `url(#${id}-f)`];
	return (
		<svg className={className} width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" focusable="false">
			{!mono && (
				<defs>
					<linearGradient id={`${id}-f`} x1="144" y1="272" x2="368" y2="360" gradientUnits="userSpaceOnUse">
						<stop offset="0" stopColor="#FF4A24" />
						<stop offset="1" stopColor="#E2163F" />
					</linearGradient>
					<linearGradient id={`${id}-t`} x1="0" y1="0" x2="0" y2="512" gradientUnits="userSpaceOnUse">
						<stop offset="0" stopColor="#1B1B21" />
						<stop offset="1" stopColor="#0A0A0D" />
					</linearGradient>
				</defs>
			)}
			{!mono && <path d={TILE_PATH} fill={`url(#${id}-t)`} />}
			{CHEVRONS.map((d, i) => (
				<motion.path
					key={d}
					d={d}
					fill="none"
					stroke={colors[i]}
					strokeWidth={mono ? 56 : 48}
					strokeLinecap="round"
					initial={intro ? { opacity: 0, y: reduce ? 0 : -12 } : false}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.2, ease: [0.2, 0, 0, 1], delay: intro ? 0.05 + 0.06 * i : 0 }}
				/>
			))}
			{!mono && <path d={TILE_PATH} fill="none" stroke="#FFFFFF" strokeOpacity={0.09} strokeWidth={3} />}
		</svg>
	);
}
