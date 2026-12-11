---

id: product-colour-systems
title: Colour systems for product pages
summary: Build a product page palette from the product itself: stage, ink, accent, per-variant colours and contrast rules.
category: art-direction
tags: [colour, palette, contrast, theme, flavours, variants, brand]
prompt: Rebuild the site's colours with the product colour systems guide from the library, deriving the palette from the product photos.
---

Product sites that feel expensive take their colours from the product and use very few of them, at full confidence. The page is a stage for the product, not a rainbow.

## Derive, don't invent

- Sample 3 colours from the product photo: the dominant body colour, the darkest shadow, and the label/print colour. Build from them.
- **Stage** (page background): a deep near-black tinted toward the product (`#14120b` for a warm sauce, `#0b1014` for a cold drink), or a saturated pastel of the product's hue for playful brands (gelato `#9C8FD0`). Never pure #000 or #fff for a hero stage.
- **Ink** (text): a warm off-white on dark (`#eeede8`), or the darkest product tone on light pastels (`#34284A` on periwinkle). Never grey text on colour.
- **Accent**: the product's signature colour (mustard label `#e6c254`, sauce orange `#e2531b`) for the display word, CTA and one highlight. One accent only.
- **Support**: one muted tone between stage and ink for labels and dividers (`#626a8a`).

## Variants (flavours, colourways)

- Each variant gets a pair: `{ bg, ink }` (and optionally an accent), defined once in a typed array and used everywhere (carousel ring, page background, buttons).
- Switching variants crossfades the stage colour (300–700 ms); the layout never changes.
- Keep every pair at the same lightness range so the page doesn't flash between light and dark.

## Contrast rules

- Body text ≥ 4.5:1 against its stage, display text ≥ 3:1. Check every variant pair, not just the default.
- Accent buttons: accent background + stage-coloured text (mustard button, near-black label) usually passes; verify.
- Over photos and video use an overlay (30–45% black) or place text on the calm part of the image.

## Tokens

- Put them in `@theme` in `app/globals.css`: `--color-stage`, `--color-ink`, `--color-accent`, `--color-muted`, and use `bg-stage text-ink`. Variants override CSS variables on a wrapper (`style={{ "--color-stage": v.bg }}`) so components don't change.

## Avoid

- Gradients as decoration, more than one accent, coloured shadows and glows, and tinted greys that fight the product's hue.
- Pure saturated primaries: shift toward the product's hue and lower saturation 10–20%.
