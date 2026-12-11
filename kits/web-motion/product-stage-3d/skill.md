---

id: product-stage-3d
title: 3D product stage
summary: A real-time 3D product (glass bottle with refraction, or your GLTF) with studio light, pointer tilt and scroll turn.
category: 3d
packages: [three, "@react-three/fiber", "@react-three/drei"]
devPackages: ["@types/three"]
tags: [three, r3f, webgl, glass, transmission, refraction, gltf, bottle, product]
prompt: Add the 3D product stage from the library to the hero, so the product turns in real 3D as the visitor scrolls and moves the pointer.
---

The product as a real object: it catches light, turns as you scroll, leans toward the pointer, and its glass bends what's behind it. The heart of sites like the pinned glass bottle on motionsites.

## When to use it

- One hero product with an interesting form or material: bottles, jars, perfume, sneakers, devices.
- You have a GLTF/GLB model, or the product is a simple solid of revolution (bottle, jar, can, cup) that the procedural bottle can approximate: edit `PROFILE`.
- Not for flat products (books, cards: use a photo with `magnetic-parallax`), and never as the only way to see the product: the `fallback` photo must be good on its own.

## How it works

- `ProductStage3D` is the light client wrapper: it renders the `fallback` (on the server and until ready), checks WebGL2, and imports `ProductScene` with `next/dynamic` (`ssr: false`) only when the stage is within one viewport (IntersectionObserver). three.js (~600 KB) never loads for visitors who don't get there.
- `ProductScene` is a React Three Fiber `Canvas`: the procedural bottle is a `LatheGeometry` from a profile of (radius, height) points — glass shell with drei's `MeshTransmissionMaterial` (real refraction, chromatic aberration, backside), a liquid with attenuation colour, a label `CanvasTexture`, a clear-coated cap.
- Light is an `<Environment>` built from `<Lightformer>` panels: studio reflections with no HDR download (drei's `preset` environments fetch from a CDN and fail offline).
- Refraction only bends what's in the WebGL scene, never DOM text behind the canvas. `backdropText` draws the giant word _inside_ the scene (a canvas texture on a plane behind the product) so the glass visibly distorts it.
- `Rig` eases the rotation every frame toward: resting rotation + idle spin + `scrollY / innerHeight × scrollSpin` + pointer × `tilt`. Pointer is read from `window`, so it works when the canvas sits under the page's DOM.
- The render loop stops (`frameloop="never"`) whenever the stage is off-screen.

## Pitfalls in Next.js App Router and React 19

- **SSR:** three and R3F touch `window`/WebGL at import time in places. Only import them in `ProductScene.tsx`, and only load that through the `dynamic(..., { ssr: false })` in `ProductStage3D` (a client component: `ssr: false` is not allowed in Server Components).
- **React 19:** R3F 9 and drei 10 are the versions for React 19; R3F 8 breaks. Keep `@types/three` matching `three`.
- **Cleanup:** geometries and canvas textures created in `useMemo` are disposed in effects; R3F disposes the renderer on unmount. If you add textures, dispose them too, or route changes leak GPU memory.
- **Hydration:** the wrapper's first render is the same on server and client (fallback visible); WebGL detection runs in an effect.
- **Fonts on canvas:** canvas text only uses a font once it's loaded; the backdrop redraws after `document.fonts.ready`. With `next/font`, pass the actual family name (e.g. `"Anton"`), not the CSS variable.
- **Resize:** R3F resizes the canvas with its parent; give the wrapper a real height (`h-dvh`, `aspect-square`).
- **Reduced motion:** no idle spin, scroll turn or tilt — a still, lit product.
- **Mobile / touch:** fewer transmission samples and a lower buffer resolution, DPR capped at 1.5 (2 on desktop). Touch-drag doesn't rotate (it would block scrolling).
- **Performance budget:** `MeshTransmissionMaterial` renders the scene again per transmissive mesh: keep at most 2 of them on screen. GLTF ≤ 3 MB, textures ≤ 2048 px; compress models with `gltf-transform` (Draco needs the decoder from a CDN; Meshopt doesn't).
- **GLTF paths:** put models in `public/models/` and pass `/models/x.glb`; `useGLTF` caches by URL.

## Usage

```tsx
import Image from "next/image";
import { ProductStage3D } from "@/components/motion/ProductStage3D";

<ProductStage3D
	className="h-dvh w-full"
	label="Solar hot sauce, a glass bottle of orange sauce with a black label"
	fallback={<Image src="/images/bottle.webp" alt="" fill sizes="100vw" className="object-contain" priority />}
	liquidColor="#e2531b"
	labelText="SOLAR"
	backdropText="SOLAR"
	backdropColors={["#e6c254", "#14120b"]}
	fontFamily="Anton, Impact, sans-serif"
/>;
```
The page can stay a Server Component (all props are data or JSX). With a model: `model="/models/sneaker.glb"`.

## Adapting it

- **Bottle shape:** edit `PROFILE` ([radius, height] from the base up; keep `HEIGHT` = the last height). A jar is short and wide; a perfume flacon has a sharp shoulder.
- **"The page scrolls behind the bottle":** put the stage in a `fixed inset-0 -z-10` layer (or `sticky top-0 h-dvh`) and let sections scroll over it; set `backdropText` to the hero word so it refracts, and make sections' backgrounds transparent. Drive extra poses from `pinned-scroll-story` scenes, or raise `scrollSpin`.
- **Glass look:** `thickness` and `distortion` for heavier glass, `chromaticAberration` 0.02–0.08, `roughness` 0.1+ for frosted.
- **Colour switch:** pass a new `liquidColor` / `labelText` (e.g. from a flavour picker); the label texture rebuilds.
- Combine with `smooth-scroll` (the scroll turn feels much better smoothed) and `split-text-reveal` for the headline.
