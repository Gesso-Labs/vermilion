---

id: editorial-type-grid
title: Editorial type scale and grid
summary: How award-level pages set type and grid: a fluid display scale, few sizes, a 12-column grid, deliberate breaks.
category: art-direction
tags: [typography, type scale, grid, layout, hero, editorial, fonts]
prompt: Rework the site's typography and grid with the editorial type scale and grid guide from the library, starting with the hero.
---

Most "AI-looking" sites fail on type: too many sizes, timid headlines, everything centred in one column. Award sites use few sizes with huge contrast, a strict grid, and one or two deliberate breaks of it.

## The scale

- Four or five sizes for the whole site, set fluidly with `clamp()` so 390 and 1440 both look designed:
  - Display (hero word): `clamp(4.5rem, 15vw, 16rem)`, leading 0.85–0.9, tracking −0.03 to −0.05em, uppercase or tight lowercase.
  - H2: `clamp(2.25rem, 6vw, 5.5rem)`, leading 0.95, tracking −0.02em.
  - H3 / lead: `clamp(1.25rem, 2vw, 1.75rem)`, leading 1.2.
  - Body: 16–18 px, leading 1.5, 55–70 characters per line (`max-w-[60ch]`).
  - Label: 11–13 px, uppercase, tracking +0.12–0.2em, medium weight.
- Steps between display and body should be ≥ 6×: contrast is the point. Nothing between body and H3.
- Put them in `@theme` (`--text-display`, …) and use only those.

## Fonts

- One display face with character (condensed grotesk: Anton, Bebas Neue, Oswald; wide: Unbounded, Syne; serif: Instrument Serif, Fraunces, Playfair) + one neutral text face (Inter, Manrope, DM Sans, Newsreader for editorial serif body). Load with `next/font/google`, `display: "swap"`, and only the weights you use.
- Never more than two families; a third only for a mono label.
- Size the display face by cap height, not font-size: condensed faces look small at the same size. Fit a hero word to the width (`w-full` + `text-[Nvw]` tuned so it spans the grid).

## The grid

- 12 columns, 4 on phones, margins 5–7vw, gutters 16–24 px (`grid grid-cols-4 md:grid-cols-12 gap-x-6 px-[6vw]`).
- Align everything to column edges; let copy blocks span 4–5 columns, never the full width.
- Asymmetry reads as designed: headline on columns 1–8, body on 9–12; an image bleeding off one edge.
- One deliberate break per page: a word overlapping an image, a giant number behind a section, the product breaking out of its box.

## Hero recipes

- **Giant word + object:** the brand or product word at display size across the full width, the product (photo or `product-stage-3d`) overlapping it; small labels in the corners (nav, a one-line claim, CTA).
- **Split statement:** two-line display headline left, a lead paragraph and CTA aligned to the right columns at the baseline of line two.
- **Editorial cover:** full-bleed photo, masthead word at the top in display size, labels as captions.

## Checks before you ship

- At 390 px the display line doesn't break mid-word and still fills the width.
- Labels and body never compete with the display line; there's one focal point per screen.
- Line lengths ≤ 70 characters; no orphans in headlines (`text-balance`).
