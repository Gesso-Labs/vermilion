---

id: magnetic-parallax
title: Magnetic CTA and parallax layers
summary: Buttons that lean toward the pointer, and layered scenes that drift by depth with pointer and scroll.
category: interaction
packages: []
tags: [magnetic, cursor, parallax, depth, pointer, hero, props]
prompt: Give the hero depth with parallax layers from the library (props and product at different depths) and make the main call to action magnetic.
---

Two small touches that make a flat page feel physical: a CTA that's pulled toward the cursor, and a scene whose layers drift at different speeds.

## When to use it

- `Magnetic`: one or two primary CTAs, round icon buttons, a "scroll" cue. Never on every link.
- `ParallaxLayers`: a hero built from cut-outs (product, props like chillies or berries, a giant word) on a backdrop.
- Not for text people read (it moves) or dense layouts.

## How it works

- `Magnetic` listens to `pointermove` on the window; within `radius` px of the element it targets `offset × strength`, outside it targets 0, and a rAF spring eases toward the target (the loop stops when settled).
- `ParallaxLayers` runs one rAF loop while the stage is on screen: each layer gets `translate3d(−pointer × depth, −pointer × depth + distanceFromViewportCentre × scroll × depth)`. Negative depth moves against the others.

## Pitfalls in Next.js App Router and React 19

- **Touch:** both skip pointer effects unless `(hover: hover) and (pointer: fine)`; scroll parallax still runs on phones.
- **Reduced motion:** nothing moves.
- **Layout:** layers are absolutely positioned inside a `relative overflow-hidden` stage with a height; give them room to drift (bleed props 5% past edges).
- **Cleanup / Strict Mode:** listeners, observers and loops are removed; `Magnetic` resets its transform.
- **Performance:** transforms only, one loop per stage, paused off-screen. Keep ≤ 6 layers.
- **Accessibility:** only the first layer is exposed; decorative layers are `aria-hidden`.

## Usage

```tsx
import { Magnetic } from "@/components/motion/Magnetic";
import { ParallaxLayers } from "@/components/motion/ParallaxLayers";

<ParallaxLayers
	className="h-dvh"
	layers={[
		{ depth: 0.2, content: <h1 className="absolute inset-0 grid place-items-center text-[22vw] font-black">HEAT</h1> },
		{
			depth: 0.9,
			className: "absolute left-[12%] top-[18%] w-[14vw]",
			content: <Image src="/images/chilli.webp" width={600} height={400} alt="" />,
		},
	]}
>
	<Magnetic>
		<a href="/shop" className="rounded-full bg-black px-8 py-4 text-white">
			Shop now
		</a>
	</Magnetic>
</ParallaxLayers>;
```

## Adapting it

- Subtle: `pointer={12}`, `scroll={0.1}`. Dramatic: depths up to 1.5 and a rotation term in the transform.
- Combine with `product-stage-3d` (as a layer with depth 0) for 3D in a 2D scene.
