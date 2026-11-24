# Design Studio

An HTML/CSS design studio with a built-in AI design agent. Every layer on the canvas is real HTML with inline CSS: edit it visually, in the code panel, or by asking the agent. The agent runs on [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi) through its SDK.

![Design Studio](docs/screenshots/studio.png)

## Made with the agent

Each design below was generated from a single prompt. The agent found the real product photo on the web (`web_search` → `find_product_images` → `design_add_image`), built the ad on the canvas, rendered it, critiqued it and refined it on its own. The editable project files are in [`docs/designs`](docs/designs) (open them with **File › Open project**).

| Nike React Gato (1080×1350 feed) | adidas Samba OG (1080×1080 feed) |
| --- | --- |
| ![Nike React Gato ad](docs/screenshots/01-nike-react-gato.png) | ![adidas Samba OG ad](docs/screenshots/02-adidas-samba-og.png) |
| Claude Opus 5.5 · thinking high · 64 tool calls · $1.56 | Claude Opus 5.5 · thinking high · 36 tool calls · $1.29 |

<details>
<summary>Prompts</summary>

**Nike React Gato**

> Design a 1080×1350 Meta feed ad for the Nike React Gato indoor football shoe (white / racer blue colourway). Use the real product photo. Art direction: elevate the classic Nike product-ad look: a soft diagonal lavender → periwinkle → deep blue gradient backdrop with a subtle radial glow behind the shoe, a huge bold condensed "NIKE REACT GATO" headline top-left, swoosh under it, the shoe large across the lower half, slightly angled, with a realistic soft floor shadow. Add a small uppercase detail label ("INDOOR · COURT · REACT FOAM"), price $129 and a white pill CTA "Shop now". It must look like a real, premium Nike campaign that makes people want to buy. Build, render, critique like a Nike creative director and refine at least twice.

**adidas Samba OG**

> Design a 1080×1080 Meta feed ad for the real adidas Samba OG (Cloud White / Core Black / Gum). Use the real product photo: find a retailer product page with web_search, then find_product_images, pick the cleanest side-profile studio shot at high resolution. Art direction: terrace-culture streetwear drop. Warm cream background with subtle paper grain; oversized outlined condensed "SAMBA" type repeated in 3 rows behind the shoe (middle row solid black, outer rows outline-only), slightly cropped off the edges; the shoe large and centered, rotated about -8° for energy, with a soft contact shadow. Small tags styled like a release card: "SINCE 1950", "TERRACE ICON", a numbered tag "№ 001", the 3-stripes mark drawn as SVG, price $100, and a black pill CTA "Shop the drop". One accent: gum brown. It should look like a real adidas Originals / END. launch post. Build, render, critique like an Originals art director, refine at least twice.

</details>

> Product photos and brand names belong to their owners and are used here only to demonstrate the tool. Use licensed images for real ads.

## Features

- **Canvas**: rectangles, ellipses, lines, text, vector shapes, images and free-form HTML blocks. Move, resize, rotate, snap, group, align, distribute, flip, zoom and pan.
- **Layers panel**: tree with groups, rename, hide, lock, drag to reorder or re-parent.
- **Properties panel**: layout, opacity, blend modes, solid and gradient fills, strokes, corner radius, shadows, blur, color adjustments, typography with 16 Google Fonts.
- **Code panel**: the HTML of the selected layer or the whole artboard. Edits apply to the canvas live.
- **Design agent**: reads the design, builds and edits layers, renders the result to look at it, runs a quality check (contrast, overlaps, clipping, alignment, tiny text) and refines. Supports reference images, the current selection, model and thinking-level selection, steering mid-run and reverting a run.
- **Files**: autosave in the browser (IndexedDB), save/open project files, export PNG, JPG, SVG or a standalone HTML page.

## Getting started

Requirements: [Bun](https://bun.sh) 1.4+, and [omp](https://github.com/can1357/oh-my-pi) installed globally and logged in to at least one model provider (`bun install -g @oh-my-pi/pi-coding-agent`, then `/login` inside `omp`).

```bash
bun install
bun run dev
```

Open http://localhost:3000. `bun run dev` starts both processes:

| Process | Address | What it is |
| --- | --- | --- |
| web | http://localhost:3000 | The Next.js studio |
| agent | ws://localhost:4317/ws | The omp agent server |

Other scripts: `bun run dev:web`, `bun run dev:agent`, `bun run build`, `bun run start`, `bun run typecheck`.

The agent server accepts `--model <pattern>`, `--thinking <level>` and `--no-image-gen`. Environment variables are listed in [`.env.example`](.env.example).

## Project structure

```
src/
├─ app/                    Next.js app router: layout, page, global styles
├─ components/studio/      React shell: TopBar, LayersPanel, Workspace, PropertiesPanel, AgentPanel
└─ lib/studio/             Editor engine
   ├─ engine/              Document model, geometry, styles, HTML serializer, history, autosave
   ├─ editor/              Canvas interactions, panels, code editor, commands and shortcuts
   ├─ io/                  Images, project files, exports
   └─ agent/               Agent chat panel and the design tools it runs in the browser
server/agent/              Agent server (Bun + omp SDK)
├─ index.ts                WebSocket server
├─ prompt.ts               The agent's design instructions
└─ lib/                    omp session, design tools, studio bridge, image loading
docs/                      README screenshots and the agent-made design files
```

## How the agent works

1. The studio connects to the agent server over a WebSocket.
2. The server runs an omp session restricted to the design tools (`design_read`, `design_render`, `design_write`, `design_update`, `design_lint`, …) plus `web_search`, `todo` and `generate_image`.
3. When the agent calls a design tool, the call is sent to the browser tab, runs against the live document (so it gets undo, autosave and the code panel), and the result, including rendered images, goes back to the agent.
