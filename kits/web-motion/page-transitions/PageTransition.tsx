"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

export interface PageTransitionProps {
	children: ReactNode;
	/** Curtain colour. Default "#0a0a0a". */
	color?: string;
	/** Seconds the curtain takes to lift. Default 0.8. */
	duration?: number;
}

/**
 * Route transitions for the App Router: put it in app/template.tsx (which re-mounts on every navigation). Each new
 * page starts under a full-screen curtain that lifts away while the content rises in. CSS transitions only (Web
 * Animations API), so it adds no dependency. Skipped on the first load (see PageLoader) and under reduced motion.
 */
export function PageTransition({ children, color = "#0a0a0a", duration = 0.8 }: PageTransitionProps) {
	const curtain = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);

	// Before paint, so the new page never flashes before the curtain covers it.
	useLayoutEffect(() => {
		const c = curtain.current;
		const body = content.current;
		if (!c || !body) return;
		// The first page of a visit has no transition: the loader (or nothing) covers it.
		const firstPage = !sessionStorage.getItem("page-transition:visited");
		sessionStorage.setItem("page-transition:visited", "1");
		if (firstPage || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const ease = "cubic-bezier(0.76, 0, 0.24, 1)";
		const lift = c.animate([{ transform: "translateY(0)" }, { transform: "translateY(-100%)" }], {
			duration: duration * 1000,
			easing: ease,
			fill: "forwards",
		});
		const rise = body.animate(
			[
				{ opacity: 0, transform: "translateY(40px)" },
				{ opacity: 1, transform: "none" },
			],
			{ duration: duration * 1000, delay: duration * 400, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "backwards" },
		);
		return () => {
			lift.cancel();
			rise.cancel();
		};
	}, [duration]);

	return (
		<>
			<div
				ref={curtain}
				aria-hidden="true"
				className="pointer-events-none fixed inset-0 z-[100] -translate-y-full"
				style={{ backgroundColor: color }}
			/>
			<div ref={content}>{children}</div>
		</>
	);
}
