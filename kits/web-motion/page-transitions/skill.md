---

id: page-transitions
title: Page loader and transitions
summary: A first-visit intro loader with a counter, and curtain transitions between routes via app/template.tsx.
category: transition
packages: []
tags: [loader, preloader, intro, route transition, curtain, template]
prompt: Add the page loader and route transitions from the library: a short intro counter on the first visit and a curtain between pages.
---

The first impression and the glue between pages: a brief branded count-up while the hero's assets arrive, and a curtain that lifts on every route change so pages feel like one piece.

## When to use it

- Image- or 3D-heavy sites where the hero needs a second to be ready; multi-page sites where hard cuts feel cheap.
- Not on web apps, checkouts or docs (people want speed), and never longer than ~2 s.

## How it works

- `PageLoader` is server-rendered covering the page (no flash). A rAF loop eases a counter to 90 on time and to 100 once `window.load` and `document.fonts.ready` resolve (after `minDuration`), then the panel slides up (Web Animations API) and unmounts. Once per session via `sessionStorage`.
- `PageTransition` goes in `app/template.tsx`, which Next re-mounts on every navigation: before paint (`useLayoutEffect`) a full-screen curtain jumps over the new page and lifts while the content rises in. The first page of a visit skips it.

## Pitfalls in Next.js App Router and React 19

- **template vs layout:** it must be `app/template.tsx` (re-mounts per route). In `layout.tsx` it would run once.
- **Exit animations** aren't possible in the App Router without delaying navigation; this is an enter transition covering the cut, which reads as a full transition.
- **Scroll position:** Next scrolls to top on navigation before the curtain lifts, so the jump is hidden.
- **Reduced motion:** neither the loader nor the curtain runs.
- **SEO / LCP:** the loader covers the page visually but the content is in the HTML; keep it short (`minDuration` ≤ 1.5) or it delays the perceived LCP.
- **With smooth-scroll:** fine; Lenis's `stopInertiaOnNavigate` stops a glide at the click.

## Usage

```tsx
// app/template.tsx
import { PageTransition } from "@/components/motion/PageTransition";
export default function Template({ children }: { children: React.ReactNode }) {
	return <PageTransition color="#14120b">{children}</PageTransition>;
}
```
```tsx
// app/layout.tsx, inside <body>
import { PageLoader } from "@/components/motion/PageLoader";
<PageLoader label="Helio & Co" colors={["#14120b", "#e6c254"]} />;
```

## Adapting it

- Brand the curtain: a logo centred in it, or two panels lifting with a stagger.
- Loader content: swap the counter for the logo drawing in (SVG `stroke-dashoffset`) or the hero word with `split-text-reveal`.
