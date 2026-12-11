---

id: webgl-image-trail
title: WebGL image trail reveal
summary: Moving the pointer paints a fading trail that reveals a second image under the first (WebGL2, no library).
category: media
packages: []
tags: [webgl, shader, hover, reveal, mask, trail, before after, cursor]
prompt: Add the WebGL image trail reveal from the library to the hero: the pointer reveals the second photo under the first.
---

Rub the picture and another shows through: raw ingredients turn into the dish, a sketch into the product, day into night. The trail fades back on its own.

## When to use it

- A pair of images with the same framing (before/after, raw/cooked, sketch/photo, two colourways).
- Desktop heroes and feature blocks. On touch it's a still (people scroll, they don't rub).
- Not for essential information: half the visitors never move the pointer over it.

## How it works

- WebGL2, two passes per frame. **Trail pass** (quarter resolution, ping-pong between two framebuffers): new value = previous × `decay` − a little, plus a soft brush along the segment from the last pointer position to the current one (a segment, not a dot, so fast moves leave no gaps).
- **Composite pass**: both images cover-fitted, mixed by `smoothstep` of the trail, with a slight wobble at the edge.
- The `<img>` of the top image renders on the server and stays as the fallback; the canvas fades in once textures are ready.

## Pitfalls in Next.js App Router and React 19

- **Same origin:** WebGL can't use cross-origin images without CORS headers. Save both images with code_add_media and pass `/images/...` paths.
- **SSR / hydration:** only the `<img>` is in the server HTML; all GL work happens in the effect.
- **Cleanup:** every texture, framebuffer, buffer and program is deleted on unmount; the rAF loop and observers stop. Leaking these across client navigations exhausts GPU memory.
- **Resize / DPR:** buffers rebuild on ResizeObserver; DPR is capped at 2 and the trail runs at quarter size.
- **Reduced motion / no WebGL2 / touch:** the plain top image.
- **Performance:** two full-screen passes, cheap; stops off-screen. Keep images ≤ 2048 px.

## Usage

```tsx
import { ImageTrailReveal } from "@/components/motion/ImageTrailReveal";

<ImageTrailReveal
	className="h-dvh"
	top="/images/chillies-raw.jpg"
	reveal="/images/sauce-pour.jpg"
	label="Fresh chillies; moving the pointer reveals the sauce they become"
/>;
```

## Adapting it

- Bigger, lingering brush: `radius={0.18}`, `decay={0.985}`. Quick sparkle: `radius={0.06}`, `decay={0.93}`.
- Ink edge: raise the wobble or replace `smoothstep(0.15, 0.55, …)` with a narrower band for a sharp mask.
- Text over it: put a heading in a sibling layer with `pointer-events: none`.
