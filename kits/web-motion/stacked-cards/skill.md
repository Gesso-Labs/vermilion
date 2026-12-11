---

id: stacked-cards
title: Sticky stacked cards
summary: Cards that stick and stack as you scroll, the covered ones shrinking and dimming like a dealt deck.
category: scroll
packages: [gsap, "@gsap/react"]
tags: [sticky, cards, stack, process, features, steps]
prompt: Turn the process (or features) section into sticky stacked cards from the library, one card per step.
---

A deck dealt by scrolling: every card sticks just below the previous one, which shrinks and dims behind it. Great for process steps, features and case studies.

## When to use it

- 3–6 cards of equal weight, each with one idea and a big image or number.
- Not for long text in cards (a covered card is unreadable) or many cards (the stack gets deep).

## How it works

- Each card is `position: sticky` with `top = top + offset × index`, so the stack's edges stay visible. No JS is needed for the stacking itself.
- For each card, a scrubbed tween scales its inner wrapper down (deeper cards a bit more) and dims it while the _next_ card travels from the bottom of the viewport to its sticky spot.

## Pitfalls in Next.js App Router and React 19

- **Sticky breaks under `overflow: hidden`** on any ancestor (and under `transform`). Keep the cards' ancestors overflow-visible; clip inside the card.
- **Space after:** the last card needs room to scroll past; leave a section after the stack.
- **Reduced motion:** the cards still stack (it's layout), without scaling or dimming.
- **Mobile:** cards at `h-[70vh]` fit phones; lower `top` to about the header height.
- **Performance:** transform and filter on a few elements; keep card images next/image with `sizes`.

## Usage

```tsx
import { StackedCards } from "@/components/motion/StackedCards";

<StackedCards top={96}>
	{steps.map((s) => (
		<article key={s.title} className="h-[70vh] rounded-3xl bg-neutral-100 p-10">
			…
		</article>
	))}
</StackedCards>;
```

## Adapting it

- Rotate covered cards slightly (`rotate: -2` in the tween) for a playful deck; `scaleTo={0.95}` for a subtle stack.
- Combine with `split-text-reveal` on each card's title (`trigger="scroll"`).
