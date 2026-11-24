# Design Studio

An HTML/CSS design studio with a built-in AI design agent. Every layer on the canvas is real HTML with inline CSS: edit it visually, in the code panel, or by asking the agent. The agent runs on [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi) through its SDK.

![Design Studio](docs/screenshots/studio.png)

## Made with the agent

Each design below was generated from a single prompt. The agent built it on the canvas, rendered it, critiqued it and refined it on its own. The editable project files are in [`docs/designs`](docs/designs) (open them with **File › Open project**).

| NORTHLINE Aero Shell (1080×1350 feed ad) |
| --- |
| ![Aero Shell launch ad](docs/screenshots/01-aero-shell-launch.png) |

<details>
<summary>Prompt</summary>

> Design a 1080×1350 Meta feed ad launching the NORTHLINE "AERO SHELL" running jacket at $189. Art direction: cinematic studio shot. Deep graphite backdrop with a soft overhead spotlight cone and a subtle floor reflection; the jacket is the hero, centered and large. Giant condensed "AERO" set behind the product for depth. Tiny uppercase label top-left ("NEW · RUNNING · SS26"), a simple custom NORTHLINE wordmark top-right. Bottom: headline "WEATHER IS A RUMOUR.", price, trust line "★ 4.9 · 1,800+ reviews · Free returns", and an electric-orange pill CTA "Shop now". It must look like a flagship campaign from a top sportswear brand. Build it, render, critique like a creative director, and refine at least twice.

Model: Claude Opus 5.5, thinking high. 25 tool calls, $1.72. NORTHLINE is a fictional brand; the jacket is a vector illustration drawn by the agent.
</details>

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
