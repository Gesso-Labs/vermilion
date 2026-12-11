---

id: split-text-reveal
title: Split-text reveal
summary: Headlines that rise out of a mask by line, word or character, on load or on scroll, without a paid plugin.
category: text
packages: [gsap, "@gsap/react"]
tags: [headline, typography, reveal, stagger, scrolltrigger, kinetic type]
prompt: Make the site's headlines reveal with the split-text reveal from the library: characters for the hero, lines for section titles.
---

Big type that arrives instead of just being there: each line, word or letter slides up from behind an invisible edge, staggered. Cheap, and the single most effective upgrade to a static hero.

## When to use it

- Hero headlines (`by="chars"`, `trigger="load"`), section titles (`by="lines"` or `"words"` on scroll), a closing statement (`scrub`).
- Display sizes only (≥ 32 px). Never on body copy, buttons or anything people need to read immediately.
- At most one character-level reveal per screen; more feels gimmicky.

## How it works

- The text is split during render into words (and characters) wrapped in `overflow: hidden` masks; each piece is translated 110% down and tweened back up (`expo.out`, staggered). React renders the pieces, so nothing rewrites the DOM after hydration.
- `by="lines"`: after layout (and again once fonts load, and on width changes) each word is tagged with the line it wrapped onto (`offsetTop`); words of one line start together, lines one after another — the classic masked line reveal without SplitText.
- `trigger="scroll"` plays when the top reaches 85% of the viewport; `scrub` ties it to the scroll between 85% and 40%.
- `\n` in `text` forces a line break.

## Pitfalls in Next.js App Router and React 19

- **SSR / hydration:** the split happens in JSX, so server and client markup are identical. Don't split in an effect with `innerHTML` (hydration mismatch, and React would wipe it on re-render).
- **Flash of text:** the pieces are visible in the server HTML and hidden by GSAP right after hydration. For a hero this can flash; add `className="invisible"` to the element and `gsap.set(el, { visibility: "visible" })` before the timeline if it's noticeable (keep it visible under reduced motion).
- **Fonts:** line grouping depends on the font: it regroups after `document.fonts.ready`. Load fonts with `next/font` (no layout shift).
- **Accessibility:** the element has `aria-label` with the full sentence and the pieces are `aria-hidden`, so screen readers don't spell letter by letter. Keep `as="h1"`/`"h2"` for structure.
- **Descenders:** the mask clips; `pb-[0.1em] -mb-[0.1em]` leaves room for g/y/p. Raise it for tight `leading-[0.85]`.
- **Cleanup / Strict Mode:** `useGSAP` + `matchMedia` revert tweens and ScrollTriggers.
- **Reduced motion:** no animation at all: the text is simply there.
- **Performance:** each piece is a transformed span; a 40-character headline is fine, a paragraph by characters isn't.

## Usage

```tsx
import { SplitTextReveal } from "@/components/motion/SplitTextReveal";

<SplitTextReveal as="h1" text={"Bright heat.\nDeep flavour."} by="chars" trigger="load" className="text-[11vw] font-black uppercase leading-[0.9]" />
<SplitTextReveal text="Small batches, real chillies and patience." by="lines" className="text-5xl font-semibold" />
```
Works from Server Component pages (props are plain data).

## Adapting it

- Feel: `duration` 1.2 + `stagger` 0.03 for slow luxury; 0.6 / 0.015 for punchy. Change the ease in the component (`power4.out` is softer).
- Rotate or skew pieces in (`rotate: 4` is set for words and lines) for a more editorial feel; set it to 0 for a cleaner rise.
- In a `pinned-scroll-story` scene: copy the split markup into the scene and add the tween to the story's timeline so it scrubs with the scene change.
