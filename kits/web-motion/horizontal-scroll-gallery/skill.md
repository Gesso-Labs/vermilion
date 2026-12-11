---

id: horizontal-scroll-gallery
title: Horizontal scroll gallery
summary: Scrolling down slides a pinned row of panels sideways, ending flush; a native swipe row under reduced motion.
category: scroll
packages: [gsap, "@gsap/react"]
tags: [horizontal, gallery, pin, scrub, collection, chapters]
prompt: Add the horizontal scroll gallery from the library for the collection, one panel per product with its photo.
---

The page turns sideways: a collection, a timeline or chapters glide past while the visitor keeps scrolling down.

## When to use it

- 4–10 visual panels (products, projects, steps) that benefit from a cinematic pass.
- Not for content people compare or must find quickly (use a grid), nor for more than ~10 panels.

## How it works

- The section pins for exactly the row's overflow (`scrollWidth − clientWidth`) and the track tweens `x` to minus that, scrubbed (`ease: "none"`), so one pixel of vertical scroll moves one pixel sideways.
- Both values are functions and `invalidateOnRefresh` re-measures them on resize and after images load.

## Pitfalls in Next.js App Router and React 19

- **Panel widths:** give panels explicit widths (`w-[70vw] md:w-[36vw]`) and images real sizes; a row that changes width after load needs `ScrollTrigger.refresh()`.
- **Edges:** add margin on the first/last panel (`first:ml-[6vw] last:mr-[6vw]`), not padding on the track, so the end stays flush.
- **Cleanup / Strict Mode:** `useGSAP` + `matchMedia` revert the pin spacer on unmount.
- **Reduced motion:** no pin; the row scrolls natively with snap.
- **Mobile / touch:** works with touch scrolling; keep panels ≥ 70vw on phones so one is in focus at a time.
- **Performance:** one transform on one element. Use next/image with `sizes="(min-width: 768px) 36vw, 70vw"`.

## Usage

```tsx
import { HorizontalScrollGallery } from "@/components/motion/HorizontalScrollGallery";

<HorizontalScrollGallery header={<h2 className="mb-8 px-[6vw] text-sm uppercase tracking-[0.2em]">The collection</h2>}>
	{products.map((p) => (
		<article key={p.slug} className="relative h-[60vh] w-[70vw] overflow-hidden rounded-2xl first:ml-[6vw] last:mr-[6vw] md:w-[36vw]">
			<Image src={p.image} alt={p.name} fill sizes="(min-width: 768px) 36vw, 70vw" className="object-cover" />
		</article>
	))}
</HorizontalScrollGallery>;
```

## Adapting it

- Parallax inside panels: in the same `matchMedia`, tween each panel's image `xPercent` with `containerAnimation` set to the row tween.
- Progress: add a bar and tween its `scaleX` on the same ScrollTrigger.
- Combine with `smooth-scroll` (strongly recommended: wheel steps are very visible sideways).
