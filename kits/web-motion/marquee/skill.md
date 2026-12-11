---

id: marquee
title: Marquee
summary: An endless ticker of quotes, logos or words: seamless loop, pause on hover, off-screen pause, reduced motion.
category: text
packages: []
tags: [ticker, press, logos, band, loop, infinite scroll]
prompt: Add a marquee from the library with the press quotes, as a band between the hero and the next section.
---

A band of text or logos sliding endlessly sideways: press quotes, client logos, a shouted brand line between sections. Pure CSS animation, so it never janks.

## When to use it

- Social proof (press quotes, logos), brand slogans as a divider band, a "new drop" ribbon.
- One or two per page. Two bands in opposite directions at different speeds look deliberate; three look busy.
- Not for content people must read fully (prices, details): a moving line is skimmed.

## How it works

- The items render twice in a `w-max` flex track; a CSS keyframe moves the track by −50% (exactly one copy plus its trailing gap), so the loop is seamless at any content width.
- The duration is measured, not guessed: one copy's width ÷ `speed` (px/s), recomputed with a ResizeObserver, so speed stays constant across screens and fonts.
- Hover or focus inside pauses it (`animation-play-state`); an IntersectionObserver pauses it off-screen.
- The animation runs on the compositor (transform only): it keeps going smoothly even while the main thread is busy.

## Pitfalls in Next.js App Router and React 19

- **SSR / hydration:** the server renders both copies paused (duration 0 until measured); no `window` during render.
- **Seams:** every item needs a stable width once fonts load; images need `width`/`height`. The trailing `pr-[gap]` is what makes −50% land exactly on the next copy.
- **Accessibility:** the second copy is `aria-hidden`; a moving region must be pausable (WCAG 2.2.2): hover/focus pause covers pointer and keyboard users. Under reduced motion it's a static row that scrolls by hand, with the duplicate hidden.
- **Tailwind:** the arbitrary `[animation:…]` classes are complete strings in the source (Tailwind only sees literal class names); if you change the keyframe names, change both places.
- **Mobile / touch:** tapping pauses through `:hover` on most mobile browsers; that's fine.
- **Performance:** no JS per frame. Avoid `backdrop-filter` or huge shadows on items (repainted every frame while moving).

## Usage

```tsx
import { Marquee } from "@/components/motion/Marquee";

<Marquee
	label="Press"
	speed={60}
	items={quotes.map((q) => (
		<span key={q.source} className="text-3xl font-semibold whitespace-nowrap">
			“{q.text}” — {q.source}
		</span>
	))}
/>;
```
Server Component pages can render it (items are JSX).

## Adapting it

- Logo wall: items as `<Image height={32} width={…} className="h-8 w-auto opacity-70" />`, `gap={64}`, `speed={40}`.
- Big shouted band: `text-[8vw] font-black uppercase`, separators (✺, •) as their own items, a contrasting background strip.
- Scroll-reactive speed: wrap with ScrollTrigger and set `playbackRate` on `el.getAnimations()[0]` from the scroll velocity.
