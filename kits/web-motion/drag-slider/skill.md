---

id: drag-slider
title: Drag slider
summary: A horizontal slider with mouse drag, inertia and snap, native touch swipe, and previous/next buttons.
category: interaction
packages: []
tags: [slider, carousel, drag, swipe, snap, inertia, products, testimonials]
prompt: Turn the product range into a drag slider from the library, one slide per product.
---

The everyday premium carousel: grab it with the mouse, throw it, and it glides and settles on a slide; swipe it on a phone like any native list.

## When to use it

- Product ranges, testimonials, articles, team members: 4–20 similar items.
- Not for the hero's single message (use `video-hero` or `product-stage-3d`) or for a few items that fit on screen.

## How it works

- The track is a native horizontal scroller with CSS scroll snap, so touch, trackpads, keyboard focus and screen readers all work for free.
- Mouse only: pointer drag sets `scrollLeft` directly (snap turned off meanwhile), tracks velocity, then a decaying rAF glide continues the throw; when it's spent, snap is restored and the browser settles on the nearest slide.
- A drag swallows the click that follows, so slides can be links.
- The buttons scroll by one slide width plus the gap; keyboard users tab through the slides (links or buttons in them), which the browser scrolls into view.

## Pitfalls in Next.js App Router and React 19

- **SSR:** plain markup; nothing runs until interaction.
- **Insets:** to align the first slide with the page margin while letting slides bleed to the screen edge, set `--slider-inset` (e.g. `6vw`) on a parent: it pads the track and its scroll-snap edge.
- **Images:** `pointer-events: none` on images stops the browser's native image drag from stealing the gesture.
- **Reduced motion:** no glide and no smooth scrolling for buttons; snap still applies.
- **Scrollbar:** hidden with `scrollbar-width: none`; keep the buttons so mouse users without a trackpad can navigate.
- **Lenis:** with `smooth-scroll` on, wheel over the slider scrolls the page; add `data-lenis-prevent` on the track if horizontal wheel scrolling matters.

## Usage

```tsx
import { DragSlider } from "@/components/motion/DragSlider";

<div style={{ "--slider-inset": "6vw" } as React.CSSProperties}>
	<DragSlider label="Our sauces">
		{sauces.map((s) => (
			<a key={s.slug} href={`/sauces/${s.slug}`} className="w-[75vw] md:w-[26vw]">
				…
			</a>
		))}
	</DragSlider>
</div>;
```

## Adapting it

- Centre snapping: change `[&>*]:snap-start` to `[&>*]:snap-center`.
- Progress: read `scrollLeft / (scrollWidth − clientWidth)` in a scroll listener (throttled with rAF) for a bar or "3 / 7".
