---

id: pinned-scroll-story
title: Pinned scroll story
summary: A product stays pinned while 2–6 scenes scroll past: copy crossfades, the product moves and turns, colours scrub.
category: scroll
packages: [gsap, "@gsap/react"]
tags: [scrolltrigger, pin, scrub, product, storytelling, timeline]
prompt: Add the pinned scroll story from the library to the home page, using the product photos already in the site.
---

The signature move of product sites: the visitor scrolls, the page stops, and one product stays on stage while the story changes around it — new copy, a new angle, a new colour — until the section releases.

## When to use it

- A single hero product with 3–5 things to say (ingredients, craft, features, the offer). One scene per idea.
- The product exists as a cut-out photo (transparent PNG/WebP), a short video, or a 3D model (`product-stage-3d`).
- Don't use it for more than 6 scenes (people lose patience while pinned) or for content they need to compare side by side.

## How it works

- The section's stage pins for `sceneLength × (scenes − 1)` viewports (ScrollTrigger `pin`), and one timeline is scrubbed by the scroll across that distance.
- The timeline has one unit per scene change. Within each unit the copy holds, swaps in the middle (fade + 40 px lift), and holds again, so each scene is readable at rest; the product tweens to the next scene's `pose` (x/y in % of the stage, rotate, scale) over the whole unit, and the stage background scrubs to the scene's `background`.
- Poses are functions of the stage size and `invalidateOnRefresh` re-reads them, so resizing and rotating a phone keep the product in place.
- `gsap.matchMedia` builds one version per condition: desktop poses vs `mobilePose` (copy below the product on phones), and a reduced-motion version where only opacity changes.
- A progress rail at the bottom tells the visitor how far the pinned section goes.

## Pitfalls in Next.js App Router and React 19

- **SSR / hydration:** the server renders scene 1 visible and the others hidden (inline style) so the first paint matches what GSAP sets; don't render scene visibility from `window` or state.
- **Cleanup:** `useGSAP` reverts every tween and ScrollTrigger on unmount (and `mm.revert()` on condition changes), which also removes the pin spacer. Without it, client navigation leaves a dead pin spacer and the next page jumps.
- **Strict Mode** mounts twice in development; `useGSAP` handles it. Never create ScrollTriggers in a plain `useEffect` without reverting them.
- **Pin and layout:** the pin wraps the stage in a spacer as tall as the scroll distance. Don't give the section `overflow: hidden` or a `transform` (it breaks `position: fixed` pinning), and don't put two pinned sections inside one transformed parent.
- **Order of pins:** ScrollTriggers created later than one below them on the page compute wrong starts. Keep sections in page order, or call `ScrollTrigger.sort()` / `ScrollTrigger.refresh()` after adding one dynamically.
- **Late images:** a hero image loading above the section shifts it down; ScrollTrigger refreshes on window load, but give images real `width`/`height` (next/image does) so nothing shifts.
- **Mobile:** `h-dvh` avoids the jump when the URL bar collapses; the copy sits below the product on phones. Keep scene copy short (title ≤ 6 words, body ≤ 20).
- **Reduced motion:** the section still pins and the copy crossfades (it's the content), but the product and copy don't move.
- **Performance:** only `transform`, `opacity` and the stage's background colour animate. A `<video>` product should be muted, `playsInline`, and ≤ 4 MB.
- **Smooth scroll:** works with or without `smooth-scroll`; with it, set `smoothing={0}` if the double smoothing feels floaty.

## Usage

```tsx
import Image from "next/image";
import { PinnedScrollStory } from "@/components/motion/PinnedScrollStory";

<PinnedScrollStory
	label="Why Solar"
	className="text-white"
	product={<Image src="/images/bottle.webp" width={640} height={1600} alt="Solar hot sauce bottle" className="h-[62vh] w-auto" priority />}
	scenes={[
		{
			eyebrow: "01 — Heat",
			title: "Bright heat. Deep flavour.",
			body: "Habanero, roasted garlic and lime.",
			pose: { x: 18, rotate: -8 },
			background: "#14120b",
		},
		{
			eyebrow: "02 — Batch",
			title: "Made in small batches.",
			align: "right",
			pose: { x: -18, rotate: 10, scale: 1.1 },
			background: "#3b1d0e",
		},
		{ eyebrow: "03 — Order", title: "Pour some sun.", align: "center", pose: { y: -8, scale: 1.2 } },
	]}
/>;
```
The page stays a Server Component: `scenes` is plain data and `product` is JSX, both serialisable.

## Adapting it

- Product: a transparent cut-out reads best (`object-contain`, no box); size it in `vh` so it fits every screen. For a video product, pass a `<video autoPlay muted loop playsInline poster=…>`; for 3D, pass the `product-stage-3d` stage and drive its rotation from scroll instead of `pose.rotate`.
- Pacing: `sceneLength={1.2}` for longer copy, `0.8` for punchy statements. `smoothing={0}` locks the scrub to the scroll.
- Copy styling: the scene markup is in the component; change the type scale or add a CTA button to the last scene there (it's your code now).
- More motion: add tweens to the timeline at `at` (e.g. a background word that slides, a number that counts) — everything on it scrubs with the scroll.
- Combine with `split-text-reveal` for headings that reveal letter by letter: build a SplitText-style split inside the scene and add its tweens at `at + 0.45`.
