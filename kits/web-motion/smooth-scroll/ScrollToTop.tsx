"use client";

import type { ReactNode } from "react";
import { useLenis } from "./SmoothScroll";

export interface ScrollToTopProps {
	children: ReactNode;
	className?: string;
}

/** A button that glides to the top of the page with Lenis (or jumps there when Lenis is off: reduced motion). */
export function ScrollToTop({ children, className }: ScrollToTopProps) {
	const lenis = useLenis();
	return (
		<button
			type="button"
			className={className}
			onClick={() => {
				if (lenis) lenis.scrollTo(0, { duration: 1.2 });
				else window.scrollTo({ top: 0 });
			}}
		>
			{children}
		</button>
	);
}
