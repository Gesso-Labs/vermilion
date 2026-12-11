"use client";

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type ReactNode, useRef } from "react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

/** Where the pinned product sits during a scene, relative to its resting place in the middle of the stage. */
export interface ProductPose {
	/** Horizontal offset in % of the stage width (−50…50). Default 0. */
	x?: number;
	/** Vertical offset in % of the stage height. Default 0. */
	y?: number;
	/** Degrees. Default 0. */
	rotate?: number;
	/** Default 1. */
	scale?: number;
}

export interface StoryScene {
	/** Small label above the title, e.g. "01 — Harvest". */
	eyebrow?: string;
	title: ReactNode;
	body?: ReactNode;
	/** Which side the copy sits on from md up (below the product on phones). Default "left". */
	align?: "left" | "right" | "center";
	/** Product pose for this scene on screens from md up. */
	pose?: ProductPose;
	/** Product pose on phones (default: `pose` without its x offset, scaled down 15%). */
	mobilePose?: ProductPose;
	/** Stage background colour for this scene (any CSS colour); scrubbed from the previous one. */
	background?: string;
}

export interface PinnedScrollStoryProps {
	scenes: StoryScene[];
	/** The pinned element: a next/image product shot, a <video>, a 3D stage. It stays in the middle while scenes scroll. */
	product: ReactNode;
	/** Scroll distance per scene, in viewport heights. Default 1. */
	sceneLength?: number;
	/** Seconds the scrubbed timeline lags behind the scroll (0 = locked to it). Default 0.6. */
	smoothing?: number;
	/** Show the progress rail at the bottom. Default true. */
	progress?: boolean;
	className?: string;
	/** Accessible name of the section. */
	label?: string;
}

const ALIGN: Record<NonNullable<StoryScene["align"]>, string> = {
	left: "md:justify-center md:items-start md:text-left md:pl-[8vw] md:pr-[52vw] md:pb-0",
	right: "md:justify-center md:items-end md:text-right md:pr-[8vw] md:pl-[52vw] md:pb-0",
	center: "md:justify-end md:items-center md:text-center md:px-[20vw] md:pb-[12vh]",
};

function mobileDefault(pose: ProductPose | undefined): ProductPose {
	return { y: pose?.y ?? 0, rotate: pose?.rotate ?? 0, scale: (pose?.scale ?? 1) * 0.85 };
}

/**
 * A pinned product story: the section pins for one viewport per scene while the copy of each scene crossfades in
 * and the product moves, turns and scales between per-scene poses, all scrubbed by the scroll. Under
 * prefers-reduced-motion it still pins and crossfades, but nothing moves.
 */
export function PinnedScrollStory({
	scenes,
	product,
	sceneLength = 1,
	smoothing = 0.6,
	progress = true,
	className = "",
	label = "Product story",
}: PinnedScrollStoryProps) {
	const root = useRef<HTMLElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const item = useRef<HTMLDivElement>(null);
	const bar = useRef<HTMLDivElement>(null);

	useGSAP(
		() => {
			const section = root.current;
			const pinned = stage.current;
			const productEl = item.current;
			if (!section || !pinned || !productEl || scenes.length === 0) return;
			const copies = gsap.utils.toArray<HTMLElement>("[data-scene]", section);
			const steps = scenes.length - 1;
			const mm = gsap.matchMedia();

			mm.add({ motion: "(prefers-reduced-motion: no-preference)", desktop: "(min-width: 768px)" }, (context) => {
				const motion = context.conditions?.motion === true;
				const desktop = context.conditions?.desktop === true;
				const poseOf = (scene: StoryScene) => (desktop ? scene.pose : (scene.mobilePose ?? mobileDefault(scene.pose)));
				const apply = (pose: ProductPose | undefined) => ({
					x: () => ((pose?.x ?? 0) / 100) * pinned.clientWidth,
					y: () => ((pose?.y ?? 0) / 100) * pinned.clientHeight,
					rotate: pose?.rotate ?? 0,
					scale: pose?.scale ?? 1,
				});
				const first = scenes[0];
				if (first) {
					if (motion) gsap.set(productEl, apply(poseOf(first)));
					if (first.background) gsap.set(pinned, { backgroundColor: first.background });
				}
				gsap.set(copies, { autoAlpha: (i: number) => (i === 0 ? 1 : 0), y: 0 });
				if (steps === 0) return;

				const tl = gsap.timeline({
					defaults: { ease: "power2.inOut" },
					scrollTrigger: {
						trigger: section,
						start: "top top",
						end: () => `+=${window.innerHeight * sceneLength * steps}`,
						pin: pinned,
						scrub: smoothing || true,
						anticipatePin: 1,
						invalidateOnRefresh: true,
					},
				});
				scenes.forEach((scene, i) => {
					if (i === 0) return;
					const at = i - 1;
					const shift = motion ? 40 : 0;
					// Hold each scene for the first and last quarter of its step; swap the copy in the middle.
					tl.to(copies[i - 1] ?? [], { autoAlpha: 0, y: -shift, duration: 0.3 }, at + 0.25);
					tl.fromTo(copies[i] ?? [], { autoAlpha: 0, y: shift }, { autoAlpha: 1, y: 0, duration: 0.3 }, at + 0.45);
					if (motion) tl.to(productEl, { ...apply(poseOf(scene)), duration: 1 }, at);
					if (scene.background) tl.to(pinned, { backgroundColor: scene.background, duration: 1, ease: "none" }, at);
				});
				if (bar.current) tl.fromTo(bar.current, { scaleX: 0 }, { scaleX: 1, duration: steps, ease: "none" }, 0);
			});
			return () => mm.revert();
		},
		{ scope: root, dependencies: [scenes, sceneLength, smoothing] },
	);

	return (
		<section ref={root} aria-label={label} className={`relative ${className}`}>
			<div ref={stage} className="relative h-dvh w-full overflow-hidden">
				<div className="pointer-events-none absolute inset-0 flex items-start justify-center pt-[14vh] md:items-center md:pt-0">
					<div ref={item} className="will-change-transform">
						{product}
					</div>
				</div>
				{scenes.map((scene, i) => (
					<div
						key={i}
						data-scene
						className={`absolute inset-0 flex flex-col items-center justify-end px-6 pb-[10vh] text-center ${ALIGN[scene.align ?? "left"]}`}
						style={i === 0 ? undefined : { opacity: 0, visibility: "hidden" }}
					>
						{scene.eyebrow && <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em] opacity-70">{scene.eyebrow}</p>}
						<h2 className="text-4xl font-semibold leading-[0.95] tracking-tight text-balance md:text-6xl">{scene.title}</h2>
						{scene.body && <div className="mt-5 max-w-md text-base leading-relaxed opacity-80 md:text-lg">{scene.body}</div>}
					</div>
				))}
				{progress && scenes.length > 1 && (
					<div className="absolute inset-x-[8vw] bottom-6 h-px bg-current/15" aria-hidden="true">
						<div ref={bar} className="h-full origin-left scale-x-0 bg-current" />
					</div>
				)}
			</div>
		</section>
	);
}
