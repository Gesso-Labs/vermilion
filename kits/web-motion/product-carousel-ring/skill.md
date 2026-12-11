---

id: product-carousel-ring
title: Product carousel ring
summary: Products on a turning ring with depth: autoplay steps, drag with inertia, keys, and colours that follow the front item.
category: interaction
packages: []
tags: [carousel, ring, lazy-susan, products, flavours, drag, autoplay, colour]
prompt: Add the product carousel ring from the library to the hero, with one item per product and the page colour following the product in front.
---

A ring of products seen from above at an angle, turning one step every few seconds: the front product swings in big, the others shrink toward the back, and the page's colour changes with it. The lazy-susan gelato hero, the rotating sneaker wall.

## When to use it

- 4–8 variants of one product (flavours, colourways, editions) where switching is the story.
- Each item has a clean cut-out image (transparent PNG/WebP, square-ish).
- Not for more than ~8 items (the back gets crowded) or items people must read (use `drag-slider`).

## How it works

- Every item sits on an ellipse: angle = (index − position) / count × 2π, x = sin(angle) × rx, y = cos(angle) × ry, so angle 0 is the front at the bottom centre. Depth (cos) drives scale, opacity and z-index.
- `position` is a fractional number of items kept in a ref; one rAF loop eases it between whole steps (ease-in-out cubic) and writes transforms straight to the DOM — no React re-render per frame.
- Dragging maps horizontal movement to position (a drag across the diameter = half a turn), tracks velocity, and on release throws on and snaps to the nearest item.
- The front index is React state (it changes once per step): it drives the background/ink crossfade (CSS transition), `aria-hidden` and the live region.
- Autoplay is an interval that skips while hovered, focused, dragged, off-screen (IntersectionObserver), in a hidden tab, or under reduced motion.

## Pitfalls in Next.js App Router and React 19

- **SSR / hydration:** the server renders every item at the centre (no transforms) and the layout runs in the first effect; keep the container `overflow-hidden` with a fixed height so nothing flashes outside. Don't compute positions during render from `window`.
- **Cleanup:** the rAF loop, ResizeObserver, IntersectionObserver and interval are all cleared on unmount.
- **Strict Mode:** effects run twice in development; each effect fully cleans up, so there's only ever one loop.
- **Resize:** the radius is a % of the container and a ResizeObserver re-lays out, so rotation and window resizes are fine.
- **Reduced motion:** no autoplay and steps jump instantly; the colour still changes (CSS transitions are short — remove `transition-colors` if you need zero motion).
- **Mobile / touch:** `touch-pan-y` lets people scroll the page vertically through the ring while horizontal drags turn it. Images have `pointer-events: none` so the browser's image drag doesn't hijack the gesture.
- **Performance:** only `transform` and `opacity` change per frame; keep item images ≤ 800 px wide (next/image with `sizes="30vw"`).
- **Accessibility:** it's a labelled carousel with real Previous/Next buttons, ←/→ keys, and a polite live region announcing the front item.

## Usage

```tsx
import Image from "next/image";
import { ProductCarouselRing } from "@/components/motion/ProductCarouselRing";

<ProductCarouselRing
	className="h-dvh"
	label="Flavours"
	items={flavours.map((f) => ({
		id: f.slug,
		label: f.name,
		background: f.bg,
		ink: f.ink,
		content: <Image src={f.image} width={800} height={800} alt={f.name} sizes="30vw" />,
	}))}
>
	<h1 className="absolute bottom-[6vh] left-[6vw] text-[12vw] font-black leading-none">GELATO LAB</h1>
</ProductCarouselRing>;
```
Children render over the ring (they inherit the front item's ink); give them `pointer-events-auto` if they're clickable. The page can stay a Server Component.

## Adapting it

- **Straight top-down lazy-susan:** `radius={[30, 30]}` with a ring image behind the items (an absolutely positioned child before the title, `-z-10`), and rotate that image by `position × 360 / count` in `layout()`.
- **Front at the top / side:** change the angle offset in `layout()` (e.g. `+ Math.PI` puts the front at the top).
- **Cards instead of products:** `backScale={0.7}`, `itemWidth={20}`, radius `[38, 8]` gives a flat 3D carousel band.
- Name the front item in big type: read the label in a child by lifting `front` into props, or show it via the live region styled visibly.
- Pairs with `split-text-reveal` for the product name and `marquee` for a band of reviews below.
