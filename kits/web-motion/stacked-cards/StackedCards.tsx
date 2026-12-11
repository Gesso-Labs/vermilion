"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { Children, isValidElement, type ReactNode, useRef } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export interface StackedCardsProps {
	/** The cards, in order. Each becomes a full-width sticky card. */
	children: ReactNode;
	/** Distance from the top where cards stick, in px. Default 80. */
	top?: number;
	/** Each earlier card is offset down by this many px, so the stack's edges show. Default 16. */
	offset?: number;
	/** How far a covered card shrinks (1 = not at all). Default 0.9. */
	scaleTo?: number;
	className?: string;
}

/**
 * Cards that stick and stack as you scroll: each card pins under the previous one and the covered card shrinks and
 * dims, like a deck being dealt. Pure CSS sticky for the stacking; GSAP only scrubs the scale and dimming.
 */
export function StackedCards({ children, top = 80, offset = 16, scaleTo = 0.9, className = "" }: StackedCardsProps) {
	const root = useRef<HTMLDivElement>(null);
	const items = Children.toArray(children);

	useGSAP(
		() => {
			const mm = gsap.matchMedia();
			mm.add("(prefers-reduced-motion: no-preference)", () => {
				const cards = gsap.utils.toArray<HTMLElement>("[data-card]", root.current);
				cards.forEach((card, i) => {
					const next = cards[i + 1];
					if (!next) return;
					const inner = card.firstElementChild;
					if (!(inner instanceof HTMLElement)) return;
					gsap.to(inner, {
						scale: scaleTo - (cards.length - i - 2) * 0.02,
						filter: "brightness(0.6)",
						ease: "none",
						scrollTrigger: { trigger: next, start: "top bottom", end: `top ${top + offset * (i + 1)}px`, scrub: true },
					});
				});
			});
			return () => mm.revert();
		},
		{ scope: root, dependencies: [items.length, top, offset, scaleTo] },
	);

	return (
		<div ref={root} className={`relative ${className}`}>
			{items.map((child, i) => (
				<div key={(isValidElement(child) && child.key) || i} data-card className="sticky pb-6" style={{ top: top + offset * i }}>
					<div className="origin-top will-change-transform">{child}</div>
				</div>
			))}
		</div>
	);
}
