---

id: image-sequence-scrub
title: Image sequence scrub
summary: Apple-style scroll film: a pinned canvas draws pre-rendered frames as you scroll, smooth in both directions.
category: media
packages: [gsap, "@gsap/react"]
tags: [canvas, sequence, frames, scrub, product reveal, apple, exploded view]
prompt: Add an image-sequence scrub from the library: extract frames from the product video, and let the scroll play them in a pinned section.
---

The AirPods-page effect: the product turns, opens or explodes exactly as fast as the visitor scrolls, forwards and backwards, with no stutter.

## When to use it

- A product reveal you can render or film as 60–150 frames (turntable, assembly, pour, unboxing).
- When `video-hero`'s scroll mode stutters: canvas frames seek instantly; video seeking depends on keyframes.
- Not for long footage (weight grows with every frame) or live-action with people.

## How it works

- Frames are files `frame-001.webp…`. They load progressively: first and last, then every 8th, 4th, 2nd, then the rest, six at a time; until a frame arrives the nearest loaded one is drawn, so scrubbing works within a second.
- A pinned ScrollTrigger tweens a frame index over `scrollLength` viewports (`snap: "frame"`), and each update draws that frame into a canvas sized to the screen × DPR (max 2), with cover/contain math.

## Pitfalls in Next.js App Router and React 19

- **Making frames:** `ffmpeg -i reveal.mp4 -vf "fps=30,scale=1600:-2" -q:v 4 public/sequences/reveal/frame-%03d.jpg` (or `-c:v libwebp -quality 70` with `.webp`). Keep 1600 px wide max and ≤ 120 frames: ~6–10 MB total.
- **Hosting:** frames must be in `public/` (same origin); code_add_media saves one file at a time, so write them with ffmpeg into `public/sequences/<name>/` as part of the build step.
- **SSR:** the canvas is empty in the server HTML; put a poster image behind it if the section is in the first screen.
- **Resize / DPR:** redraws on resize; the canvas buffer follows its CSS size.
- **Reduced motion:** no pin, one middle frame as a still.
- **Mobile:** memory: 120 decoded 1600 px frames ≈ 900 MB of bitmap on some phones. Serve 800 px frames to phones (a second pattern via `matchMedia`) or cut the count.

## Usage

```tsx
import { ImageSequenceScrub } from "@/components/motion/ImageSequenceScrub";

<ImageSequenceScrub src="/sequences/can/frame-{frame}.webp" frameCount={96} scrollLength={3} label="The can opens and the drink pours out">
	<p className="absolute bottom-10 left-10 text-4xl font-bold">Crack it open.</p>
</ImageSequenceScrub>;
```

## Adapting it

- Captions per range: add ScrollTriggers on the same section with `start`/`end` as percentages of the pin, fading copy in and out.
- Combine with `smooth-scroll` (required for a buttery feel with a wheel).
