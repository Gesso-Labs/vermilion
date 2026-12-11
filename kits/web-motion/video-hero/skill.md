---

id: video-hero
title: Video hero
summary: Full-screen video hero with poster, lazy loading, off-screen pause, reduced-motion still, or scroll-scrubbed playback.
category: media
packages: []
tags: [video, hero, background video, poster, scroll scrub, film]
prompt: Turn the hero into a full-screen video hero from the library, using the video in the site (or a fitting stock clip), with the headline over it.
---

A film instead of a photo: the hero breathes. Done right it costs nothing until it's on screen and degrades to a strong still.

## When to use it

- The brand has motion footage (process, texture, product in use), 6–15 s, that loops cleanly.
- `mode="scroll"`: a product reveal or a camera move the visitor drives (the four-scene pinned product story with video).
- Not when the only footage is generic stock of people smiling at laptops: a great photo beats it.

## How it works

- The `<video>` renders with its poster and no `src`; an IntersectionObserver sets `src` once the section is within half a viewport, so the page's first load only pays for the poster.
- Loop mode: `autoPlay muted loop playsInline` (all required for mobile autoplay), paused when off-screen.
- Scroll mode: the section is `(scrollLength + 1) × 100dvh` tall with a sticky stage; each frame maps the section's scroll progress to a target time and eases `currentTime` toward it.
- A black overlay (`overlay` 0–1) keeps text over the video legible.

## Pitfalls in Next.js App Router and React 19

- **Autoplay rules:** without `muted` and `playsInline` iOS shows a play button or full-screens the video. React sets `muted` as a property, which is what Safari checks.
- **SSR / hydration:** the server renders the poster-only video; `src` arrives after mount. Don't read `window` during render.
- **Reduced motion:** no `src` is ever set: the poster stays as a still image. The poster must be a good image on its own (same framing as the first frame).
- **Scroll scrubbing needs dense keyframes:** browsers can only seek to keyframes quickly. Encode with a keyframe every frame or two: `ffmpeg -i in.mp4 -c:v libx264 -g 2 -crf 23 -an -movflags +faststart out.mp4`. Normal web encodes stutter when scrubbed. For very smooth scrubs use `image-sequence-scrub` instead.
- **Size budget:** loop ≤ 4 MB (1080p, CRF 26–28, no audio track: `-an`), `+faststart` so it starts before fully downloaded. Save it with code_add_media under `public/videos/`.
- **Mobile:** many phones block autoplay in low-power mode; the poster covers that. Use a portrait crop or `object-position` for 390 px.
- **Cleanup:** the observer and rAF loop are cleared on unmount.

## Usage

```tsx
import { VideoHero } from "@/components/motion/VideoHero";

<VideoHero src="/videos/hero.mp4" poster="/images/hero-poster.jpg" overlay={0.4}>
	<div className="mt-auto p-[6vw]">
		<h1 className="text-[9vw] font-black leading-none">Made by hand.</h1>
	</div>
</VideoHero>;
```
Children sit in a full-height flex column over the video. Scrubbed: `mode="scroll" scrollLength={3}`.

## Adapting it

- Make the poster from the first frame: `ffmpeg -i hero.mp4 -frames:v 1 -q:v 3 poster.jpg`.
- Text animation: put a `split-text-reveal` headline (`trigger="load"`) in the children.
- Scroll mode + copy: place absolutely positioned captions in the children and fade them with ScrollTrigger on the section (or use `pinned-scroll-story` with the video as `product`).
