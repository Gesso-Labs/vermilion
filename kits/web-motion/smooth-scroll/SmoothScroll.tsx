"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

gsap.registerPlugin(ScrollTrigger);

const LenisContext = createContext<Lenis | null>(null);

/** The page's Lenis instance (null on the server, before mount and under reduced motion: scroll natively then). */
export function useLenis(): Lenis | null {
	return useContext(LenisContext);
}

export interface SmoothScrollProps {
	children: ReactNode;
	/** Smoothing per frame, 0–1: lower is smoother and slower (0.08 feels luxurious, 0.12 snappy). Default 0.1. */
	lerp?: number;
	/** Wheel speed multiplier. Default 1. */
	wheelMultiplier?: number;
	/** Smooth-scroll to in-page `#anchor` links, offset by this many px (e.g. -80 for a fixed header). Default 0. */
	anchorOffset?: number;
}

/**
 * Smooth wheel scrolling for the whole page (Lenis), driven by GSAP's ticker so ScrollTrigger animations and the
 * scroll position update in the same frame. Touch keeps native scrolling. Under prefers-reduced-motion the page
 * scrolls natively; the choice follows the setting live.
 *
 * Put it once in app/layout.tsx around {children}. Mark nested scrollers (modals, code blocks) with
 * `data-lenis-prevent` so they scroll on their own.
 */
export function SmoothScroll({ children, lerp = 0.1, wheelMultiplier = 1, anchorOffset = 0 }: SmoothScrollProps) {
	const [lenis, setLenis] = useState<Lenis | null>(null);

	useEffect(() => {
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
		let instance: Lenis | null = null;
		const tick = (time: number) => instance?.raf(time * 1000);

		const stop = () => {
			if (!instance) return;
			gsap.ticker.remove(tick);
			gsap.ticker.lagSmoothing(500, 33);
			instance.destroy();
			instance = null;
			setLenis(null);
		};
		const apply = () => {
			stop();
			if (!reduce.matches) {
				instance = new Lenis({
					lerp,
					wheelMultiplier,
					autoRaf: false,
					anchors: { offset: anchorOffset },
					stopInertiaOnNavigate: true,
				});
				instance.on("scroll", ScrollTrigger.update);
				gsap.ticker.add(tick);
				// Lenis interpolates by elapsed time: GSAP must not squash long frames.
				gsap.ticker.lagSmoothing(0);
				setLenis(instance);
			}
			ScrollTrigger.refresh();
		};

		apply();
		reduce.addEventListener("change", apply);
		return () => {
			reduce.removeEventListener("change", apply);
			stop();
		};
	}, [lerp, wheelMultiplier, anchorOffset]);

	return <LenisContext value={lenis}>{children}</LenisContext>;
}
