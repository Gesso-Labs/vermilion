---

id: smooth-scroll
title: Smooth scroll
summary: Lenis smooth wheel scrolling synced to GSAP ScrollTrigger, with anchors, reduced motion and a scroll-to API.
category: scroll
packages: [lenis, gsap]
tags: [lenis, scrolltrigger, inertia, anchors, layout]
prompt: Add smooth scrolling from the library to the whole site, so the scroll feels weighted and every scroll animation stays in sync.
---

Weighted, inertial wheel scrolling for the whole site: the feel of most award sites. It's the base layer the other scroll skills (pinned story, horizontal gallery, image sequence, stacked cards) sit on; they work without it, but feel cheaper.

## When to use it

- Any page with scroll-driven motion (pins, scrubs, parallax): smoothing hides the wheel's 100 px steps, which otherwise make scrubbed timelines jump.
- Editorial and product pages that should feel calm and expensive.
- Skip it for web apps, dashboards and long-form reading pages: people expect native scrolling there.

## How it works

- `SmoothScroll` creates one Lenis instance after mount and drives it from GSAP's ticker (`autoRaf: false`, `gsap.ticker.add`), so Lenis moves the page and ScrollTrigger reads the new position in the same frame (`lenis.on("scroll", ScrollTrigger.update)`). One rAF loop for everything.
- Lenis scrolls the real window (it animates `window.scrollTo`), so `position: sticky`, ScrollTrigger pins, `IntersectionObserver` and the browser's scroll restoration all keep working.
- Touch devices keep native momentum scrolling (Lenis leaves touch alone by default); only wheel and trackpad input are smoothed.
- `useLenis()` returns the instance for `lenis.scrollTo(target)` (anchors, "back to top", a "scroll to explore" button); `ScrollToTop` shows the pattern.

## Pitfalls in Next.js App Router and React 19

- **SSR:** Lenis touches `window`, so it's created in `useEffect` only; the component renders its children on the server unchanged. Never create Lenis at module scope.
- **One instance:** put `<SmoothScroll>` once, in `app/layout.tsx` around `{children}`. Two instances fight over the scroll position and the page shudders. Don't also use `lenis/react`'s `ReactLenis`.
- **Strict Mode** runs effects twice in development: the cleanup destroys the instance and removes the ticker callback, so the second run starts clean. Keep that cleanup if you edit it.
- **Lag smoothing:** `gsap.ticker.lagSmoothing(0)` is required while Lenis runs, else after a slow frame GSAP reports a shortened delta and the scroll stutters. It's restored when Lenis stops.
- **Styles:** `lenis/dist/lenis.css` is imported by the component. Don't set `scroll-behavior: smooth` on `html` (Tailwind's `scroll-smooth` included): it fights Lenis.
- **Nested scrollers** (a modal, a code block, a horizontally scrolling list) need `data-lenis-prevent` on the scrolling element, or the wheel scrolls the page instead.
- **Layout changes:** images and fonts that load late change the page height. ScrollTrigger refreshes on load and resize by itself; after changing the layout in code (an accordion, a filter), call `ScrollTrigger.refresh()`.
- **Reduced motion:** under `prefers-reduced-motion: reduce` Lenis is not created and the page scrolls natively; it follows the setting live.
- **Route changes:** `stopInertiaOnNavigate` stops a glide when the user clicks a link, so the next page starts at the top. Next.js handles the scroll reset itself.
- **Fixed headers:** pass `anchorOffset={-headerHeight}` so `#section` links don't land under the header.
- **Performance:** nothing runs while the page is idle except GSAP's ticker; keep scroll handlers out of React state (no `setState` per scroll event).

## Usage

```tsx
// app/layout.tsx (a Server Component: SmoothScroll is the client boundary)
import { SmoothScroll } from "@/components/motion/SmoothScroll";

export default function RootLayout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body>
				<SmoothScroll lerp={0.09}>{children}</SmoothScroll>
			</body>
		</html>
	);
}
```
```tsx
// Anywhere below it, in a client component:
import { useLenis } from "@/components/motion/SmoothScroll";
const lenis = useLenis();
lenis?.scrollTo("#story", { offset: -72, duration: 1.4 });
```
```tsx
import { ScrollToTop } from "@/components/motion/ScrollToTop";
<ScrollToTop className="rounded-full border px-4 py-2 text-sm">Back to top</ScrollToTop>;
```

## Adapting it

- Feel: `lerp` 0.07–0.09 for slow luxury, 0.1 default, 0.12–0.15 for a snappier product site. `wheelMultiplier` 0.8–0.9 makes long pages feel heavier.
- Pair it with `pinned-scroll-story`, `horizontal-scroll-gallery`, `image-sequence-scrub` or `stacked-cards`: they all use ScrollTrigger, which this keeps in sync.
- To smooth touch too (rarely worth it: it fights native momentum), add `syncTouch: true` to the Lenis options.
