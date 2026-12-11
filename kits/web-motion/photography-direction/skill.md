---

id: photography-direction
title: Photography direction
summary: Choose, crop and treat real photos like an art director: cut-outs, crops, light, consistency, and what to avoid.
category: art-direction
tags: [photography, images, crop, cut-out, stock, product photo, hero image]
prompt: Review and redo the site's imagery with the photography direction guide from the library: better crops, consistent light, real product shots.
---

Images decide whether a site looks premium. Fewer, better, consistently treated images beat many average ones.

## Choosing

- **Product first:** the real product, shot on a clean background (studio white or transparent cut-out). Find it with web search + find_product_images (retailers often have cleaner shots than brand sites) and save it with code_add_media; generate it only when there's no real product.
- **Supporting photos:** texture and process (ingredients, hands at work, materials) beat people-smiling stock. On Unsplash/Pexels search for nouns + light ("dried chillies dark background", "gelato top down pastel").
- Pick one light: all warm low-key, or all bright high-key; all top-down, or all eye-level. Mixing kills the art direction.
- Reject: watermarks, visible logos of other brands, AI artefacts (hands, text), busy backgrounds behind a product, anything below 1600 px wide for full-bleed use.

## Cropping

- Crop for the layout, not the original framing: full-bleed hero 16:9 desktop and 4:5 phone (use `object-position` to keep the subject), cards 4:5 or 1:1, editorial strips 21:9.
- Rule of thirds or dead centre, never "almost centred". Leave room on the side where the headline sits.
- Tight crops on texture (fill the frame), generous space around products.
- Put `object-cover` on `fill` images inside a sized box; set `sizes` so phones don't download desktop files.

## Cut-outs

- Transparent product cut-outs (PNG/WebP) let the product overlap type and sections: the signature move of product sites. If you only have a shot on white, place it on a white/very light panel with `mix-blend-mode: multiply`, or generate a cut-out.
- Ground every cut-out with a soft contact shadow (`drop-shadow(0 24px 30px rgba(0,0,0,.25))` or a blurred ellipse under it).

## Treatment

- Same grade for all images: a light warm or cool tint, slight contrast. A CSS filter (`saturate(.9) contrast(1.05)`) or a duotone for supporting shots unifies mismatched stock.
- Grain or noise overlays at 3–6% opacity make generated or stock images feel photographic.
- Never stretch, never upscale small images, never put text over a busy area without an overlay.

## Motion with photos

- Give the hero image one motion only: a slow scale from 1.08 to 1 on load, scroll parallax (`magnetic-parallax`), or the trail reveal (`webgl-image-trail`). Not all three.
