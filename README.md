<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/lockup-dark.svg">
    <img src="docs/brand/lockup-light.svg" alt="Vermilion" width="420">
  </picture>
</p>

<p align="center">
  <b>Design it. Build it. One open-source studio, with the AI agent you already use.</b>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

Vermilion is an open-source studio where you and your AI agent design and build together: social posts and ads, slides, print and brand graphics on the canvas, and websites and web apps as real Next.js projects. Everything you make is real code you own. Shape designs on the canvas, edit the code directly, or ask the agent, which designs, looks at its own result and refines it.

Bring the agent you already use: [omp (oh-my-pi)](https://github.com/can1357/oh-my-pi), Claude Agent with your own API key, or Claude Code, Cursor and Codex over MCP (`npx vermilion-mcp`). See the [roadmap](docs/ROADMAP.md).

![Vermilion](docs/screenshots/studio.png)

## Workspaces

Your work lives in workspaces: folders on your computer (`~/Vermilion` by default), one folder per project. Home shows what you worked on recently, All projects lets you search, rename, duplicate and delete, and **Ctrl+K** jumps to any project or action.

|                                                             |                                                                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| ![Home](docs/screenshots/workspace/01-home.png)             | ![All projects](docs/screenshots/workspace/02-projects.png)           |
| ![New design](docs/screenshots/workspace/03-new-design.png) | ![Command palette](docs/screenshots/workspace/04-command-palette.png) |

## Websites

A website is a real Next.js + Tailwind CSS project in your workspace. Vermilion runs its dev server and shows it live at mobile, tablet and desktop widths; ask the agent to build or change it and it edits the code, screenshots the result at several widths, checks it and refines.

The editor follows the agent as it works. The agent sits on the left; switch the main area between **Preview** and **Code**. The file tree marks the file the agent is editing, new files slide in, the preview shows when it's rebuilding and catches errors with a link to the exact line and an "Ask the agent to fix it" button. Edit the files yourself in the Code view any time.

|                                                                    |                                                                                     |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| ![Website editor](docs/screenshots/website/01-editor-desktop.png)  | ![Code view while the agent works](docs/screenshots/website/08-code-view.png)       |
| ![All three viewports](docs/screenshots/website/02-editor-all.png) | ![A compile error with a fix button](docs/screenshots/website/06-compile-error.png) |

## Web apps

A web app is the same kind of real Next.js project, built to be used rather than read. Start from the **Dashboard** (overview with a chart, customers, orders, settings) or **CRM** (a drag-and-drop deal pipeline, contacts, deal notes) template. Both keep their data in local JSON files and save your changes in the browser, so they run with no backend. The **Screens** view (Alt+3) maps every screen and the links between them, read from the code; click a screen to open it.

|                                                           |                                                      |
| --------------------------------------------------------- | ---------------------------------------------------- |
| ![CRM pipeline](docs/screenshots/apps/04-crm-preview.png) | ![Screens map](docs/screenshots/apps/03-screens.png) |

## Images, video and motion

Websites and web apps can carry real imagery. The agent finds real product photos on the web, generates images when your agent has an image model (otherwise it uses free stock photos), and saves them into the site as files it uses with `next/image`. Add your own images and videos with **Add media** or by dropping them onto the editor, then click **Use in the site**; images you attach to a prompt are saved for the agent too. It installs what it needs while the site keeps running (GSAP, Motion, React Three Fiber) and follows short guides for scroll-driven motion, 3D and art direction.

|                                                                            |                                                                         |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Blendy hero with real photos](docs/screenshots/media/02-blendy-hero.png) | ![A pinned scroll section](docs/screenshots/media/03-blendy-scroll.png) |
| ![Your media in the Code view](docs/screenshots/media/01-media.png)        |                                                                         |

## Publish

Put a website or web app online with **Publish** in the editor's top bar. Connect your Vercel account once by pasting a token ([vercel.com/account/tokens](https://vercel.com/account/tokens)); it's saved on your computer and only ever sent to Vercel. Vermilion uploads the project (never `node_modules`, `.next`, `.env` files or what `.gitignore` leaves out), follows Vercel's build and shows the live address. Publishing again updates the same site, the button tells you when the project changed since, and a failed build comes with its first error and **Ask the agent to fix it**.

|                                                            |                                                                 |                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ |
| ![Connect Vercel](docs/screenshots/publish/01-connect.png) | ![Building on Vercel](docs/screenshots/publish/02-building.png) | ![The live site](docs/screenshots/publish/03-live.png) |

## Use it from Claude Code, Cursor or Codex

Vermilion is also an MCP server, so the coding agent you already use can design and build in it, including on a Claude subscription. It's published as [`vermilion-mcp`](https://www.npmjs.com/package/vermilion-mcp) on npm and listed in the [official MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.Gesso-Labs/vermilion`. Connect once, for example in Claude Code:

```sh
claude mcp add vermilion -- npx -y vermilion-mcp
```

With Vermilion running, Claude Code can also connect straight to it: `claude mcp add --transport http vermilion http://localhost:4317/mcp`. Agents that set servers up themselves (such as Cline) can follow [llms-install.md](llms-install.md).

The agent gets the same tools as the built-in agents (create and open projects, design on the canvas, build websites and apps, screenshot and check its work), and you watch it work live in the studio: its own turn in the agent panel, files lighting up in the tree, the preview updating. **Agent settings → Use Vermilion from your coding agent** has the setup for Claude Code, Cursor, Codex and any stdio client; see [`packages/mcp-server`](packages/mcp-server) for details.

|                                                                                      |                                                               |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| ![Claude Code working in a website](docs/screenshots/mcp/01-claude-code-working.png) | ![Setup in Agent settings](docs/screenshots/mcp/02-setup.png) |

## First run

On first launch Vermilion sets you up in five steps: pick your agent, its model and effort, what you're making, your brand, then describe your first design. The preview on the right follows every choice.

|                                                               |                                                                    |
| ------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Welcome](docs/screenshots/onboarding/01-welcome.png)        | ![Choose your agent](docs/screenshots/onboarding/02-agent.png)     |
| ![Model and effort](docs/screenshots/onboarding/03-model.png) | ![What are you making?](docs/screenshots/onboarding/04-format.png) |
| ![Your brand](docs/screenshots/onboarding/05-brand.png)       | ![Your first design](docs/screenshots/onboarding/06-prompt.png)    |

## Made with the agent

### Websites

Each site below was built by Vermilion's agent in a website project: it wrote the Next.js code, brought in the images, installed what it needed, screenshotted its work at several widths and refined it. Click a clip for the full video; the complete, runnable source of each site is in [`examples/websites`](examples/websites).

**MONS**: a one-screen techwear product hero recreated from a [detailed brief](examples/websites/mons/BRIEF.md). Moving the cursor paints a WebGL "unmask" trail that reveals the face under the visor, edged in cherry red; everything else drifts away from the cursor; it opens with a pixel loader and a slice-glitch wipe, and kit pieces open spec cards.

[![MONS: unmask trail, parallax and spec cards](docs/showcase/mons.gif)](apps/web/public/showcase/mons.mp4)

[Source](examples/websites/mons)

| Blendy: smoothie brand with a pinned scroll story                          | Vermilion's own landing page                                                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [![Blendy](docs/showcase/blendy.gif)](apps/web/public/showcase/blendy.mp4) | [![Vermilion landing](docs/showcase/vermilion-landing.gif)](apps/web/public/showcase/vermilion-landing.mp4) |
| [Source](examples/websites/blendy-smoothies)                               | [Source](examples/websites/vermilion-landing)                                                               |

| HIVEN: raw honey, one jar through four scenes                                 | Gelato Lab: artisan gelato with a rotating bowl ring                                    |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [![HIVEN](docs/showcase/hiven.gif)](apps/web/public/showcase/hiven.mp4)       | [![Gelato Lab](docs/showcase/gelato-lab.gif)](apps/web/public/showcase/gelato-lab.mp4)  |
| [Source](examples/websites/hiven) · [Brief](examples/websites/hiven/BRIEF.md) | [Source](examples/websites/gelato-lab) · [Brief](examples/websites/gelato-lab/BRIEF.md) |

### Designs on the canvas

Each design below was generated from a single prompt. The agent found the real product photos on the web (`web_search` → `find_product_images` → `design_add_image`), built the design on the canvas, rendered it, critiqued it and refined it on its own. The editable project files are in [`examples/designs`](examples/designs) (open them with **File › Open project**).

| Nike React Gato (1080×1350 feed)                               | adidas Samba OG (1080×1080 feed)                               |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Nike React Gato ad](docs/screenshots/01-nike-react-gato.png) | ![adidas Samba OG ad](docs/screenshots/02-adidas-samba-og.png) |

| The North Face 1996 Retro Nuptse (1080×1920 Story)                          | New Balance 990v6 (1080×1350 feed)                                 |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![The North Face Nuptse Story ad](docs/screenshots/03-tnf-nuptse-story.png) | ![New Balance 990v6 ad](docs/screenshots/04-new-balance-990v6.png) |

| Salomon XT-6 (1080×1350 feed)                                           | Air Jordan 1 High OG "Chicago" (1080×1920 Story)                                   |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ![Salomon XT-6 topographic poster](docs/screenshots/05-salomon-xt6.png) | ![Air Jordan 1 museum exhibit Story](docs/screenshots/06-air-jordan-1-exhibit.png) |

| Arc'teryx "The Whole Kit" bundle (1080×1350 feed)                             | "I tested 10 indoor shoes" (1280×720 YouTube thumbnail)                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![Arc'teryx complete-the-kit bundle ad](docs/screenshots/07-arcteryx-kit.png) | ![Futsal shoe test YouTube thumbnail](docs/screenshots/08-futsal-shoes-thumbnail.png) |

<details>
<summary>Prompts</summary>

**Nike React Gato**

> Design a 1080×1350 Meta feed ad for the Nike React Gato indoor football shoe (white / racer blue colourway). Use the real product photo. Art direction: elevate the classic Nike product-ad look: a soft diagonal lavender → periwinkle → deep blue gradient backdrop with a subtle radial glow behind the shoe, a huge bold condensed "NIKE REACT GATO" headline top-left, swoosh under it, the shoe large across the lower half, slightly angled, with a realistic soft floor shadow. Add a small uppercase detail label ("INDOOR · COURT · REACT FOAM"), price $129 and a white pill CTA "Shop now". It must look like a real, premium Nike campaign that makes people want to buy. Build, render, critique like a Nike creative director and refine at least twice.

**adidas Samba OG**

> Design a 1080×1080 Meta feed ad for the real adidas Samba OG (Cloud White / Core Black / Gum). Use the real product photo: find a retailer product page with web_search, then find_product_images, pick the cleanest side-profile studio shot at high resolution. Art direction: terrace-culture streetwear drop. Warm cream background with subtle paper grain; oversized outlined condensed "SAMBA" type repeated in 3 rows behind the shoe (middle row solid black, outer rows outline-only), slightly cropped off the edges; the shoe large and centered, rotated about -8° for energy, with a soft contact shadow. Small tags styled like a release card: "SINCE 1950", "TERRACE ICON", a numbered tag "№ 001", the 3-stripes mark drawn as SVG, price $100, and a black pill CTA "Shop the drop". One accent: gum brown. It should look like a real adidas Originals / END. launch post. Build, render, critique like an Originals art director, refine at least twice.

**The North Face 1996 Retro Nuptse**

> Design a 1080×1920 Instagram/Facebook Story ad for the real The North Face Men's 1996 Retro Nuptse Jacket in TNF Black (or Summit Gold if that photo is cleaner). Use the real product photo. Art direction: cinematic winter campaign. Deep night-blue to black gradient with a cold rim-light glow behind the jacket, falling snow particles, the jacket huge in the middle third with a soft shadow. Top: "THE NORTH FACE" wordmark plus a small "NEVER STOP EXPLORING" line. Headline: "BUILT FOR −20°." in a bold condensed face. Spec row with thin dividers: "700-fill goose down · Packable · Water-repellent". Price $330 and a full-width white pill CTA "Shop Nuptse". Keep the top 250px and bottom 300px free of key text/buttons (Story safe zones). Build, render, critique like a creative director, refine at least twice.

**New Balance 990v6**

> Design a 1080×1350 Meta feed ad for the real New Balance Made in USA 990v6 in Grey. Use the real product photo. Art direction: quiet-luxury editorial, like a page from a fashion magazine (Aimé Leon Dore × Kinfolk). Warm stone background with subtle grain, generous whitespace, the shoe as the calm hero on a pale stone plinth with a soft contact shadow. Refined serif headline (DM Serif Display) "Grey is a colour. Grey is a mood."; small-caps magazine details like "N° 990 — THE GREY ISSUE"; a hairline rule with specs "Made in USA · Pigskin suede & mesh · FuelCell + ENCAP"; small price "$200"; a minimal outlined CTA "Shop the 990v6 →"; the NB wordmark small. Build, render, critique like a luxury art director, refine at least twice.

**Salomon XT-6**

> Design a 1080×1350 Meta feed ad for the real Salomon XT-6. Use the real product photo. Art direction: "field-tested" gorpcore technical poster. A deep moss/charcoal backdrop covered in fine topographic contour lines (hand-built SVG paths, one highlighted contour in the accent colour), coordinate labels, a compass mark and subtle film grain. The shoe floats large across the middle with a realistic shadow on the terrain. Huge outlined "XT-6" type behind it. Three technical callouts with thin leader lines pointing at real parts of the shoe: Quicklace, SensiFit, Contagrip. Headline "MOUNTAIN-BORN. CITY-WORN.", price $200, CTA "Shop XT-6". Build, render, zoom-render every callout to check the leader lines hit the right parts, critique like a top creative director and refine at least three times.

**Air Jordan 1 High OG**

> Design a 1080×1920 Story ad for the real Air Jordan 1 Retro High OG. Use the real product photo. Art direction: "the shoe as a museum artefact". A near-black gallery room with a dramatic overhead spotlight beam and floating dust, the shoe on a matte stone plinth in a glass vitrine with a crisp contact shadow, and a museum placard in small refined type. Top: an exhibition title in an elegant serif ("EXHIBIT 01 — THE ORIGINAL") with a gold hairline. Bottom: headline "SOME THINGS DON'T AGE.", price $180 and a CTA "Reserve your pair". Respect Story safe zones. Build, render, zoom-render the shoe and placard, critique like a top creative director and refine at least twice.

**Arc'teryx "The Whole Kit"**

> Design a 1080×1350 Meta feed ad selling a "complete the kit" bundle of three real Arc'teryx products: the Beta AR Jacket (hero), the Mantis 2 Waist Pack and the Bird Head Toque. Use a real product photo for each. Art direction: Swiss/International-style retail grid, calm and expensive. Light warm-grey background with a precise grid; the jacket as the large hero on the left two-thirds, the waist pack and toque in two smaller cells on the right, each on its own soft shadow. Each product gets an item number, name and price, with plus signs between items. Headline "THE WHOLE KIT." with a sub-line "Shell, pack, toque. Built for weather you didn't plan for.", a bundle price block with the saving, a black CTA "Shop the kit", a text wordmark and a trust line. Build, render, zoom-render each product cell, critique like a top creative director and refine at least twice.

</details>

> Product photos and brand names belong to their owners and are used here only to demonstrate the tool. Use licensed images for real ads.

## Features

- **Canvas**: rectangles, ellipses, lines, text, vector shapes, images and free-form code blocks. Move, resize, rotate, snap, group, align, distribute, flip, zoom and pan.
- **Layers panel**: tree with groups, rename, hide, lock, drag to reorder or re-parent.
- **Properties panel**: layout, opacity, blend modes, solid and gradient fills, strokes, corner radius, shadows, blur, color adjustments, typography with 16 Google Fonts.
- **Code panel**: the code of the selected layer or the whole artboard. Edits apply to the canvas live.
- **Design agent**: reads the design, builds and edits layers, renders the result to look at it, runs a quality check (contrast, overlaps, clipping, alignment, tiny text) and refines. Supports reference images, the current selection, model and thinking-level selection, steering mid-run and reverting a run.
- **Bring your own agent**: omp or Claude Agent (your own Anthropic API key), switchable any time from the status badge in the top bar.
- **Onboarding and brand kit**: a first-run setup, and a brand kit (name, colours, fonts, logo) the agent receives with every prompt.
- **Workspaces and projects**: projects saved as folders on your computer with thumbnails, Home with recent projects, All projects with search, and a Ctrl+K command palette. Save/open `.studio.json` files and export PNG, JPG, SVG or a standalone web page.

## Getting started

Requirements: [Bun](https://bun.sh) 1.4+, and at least one agent:

| Agent            | Setup                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **omp**          | Install [omp](https://github.com/can1357/oh-my-pi) globally and log in to at least one model provider (`bun install -g @oh-my-pi/pi-coding-agent`, then `/login` inside `omp`) |
| **Claude Agent** | Your own Anthropic API key from [console.anthropic.com](https://console.anthropic.com). Paste it during setup or in Agent settings                                             |

On first launch, Vermilion walks you through choosing an agent, a model, what you're making and your brand. You can switch agents any time from the status badge in the top bar or **Help › Agent settings**. API keys are saved only on your computer (`~/.vermilion/agent-server.json`), never in the browser; an `ANTHROPIC_API_KEY` environment variable also works. The Claude Agent uses only the key you provide, never a claude.ai login. Details: [packages/agent-claude](packages/agent-claude/README.md).

```bash
bun install
bun run dev
```

Open http://localhost:3000 (Next.js picks the next free port if 3000 is taken). `bun run dev` starts both processes:

| Process | Address                              | What it is                                    |
| ------- | ------------------------------------ | --------------------------------------------- |
| web     | http://localhost:3000                | The Next.js studio                            |
| server  | http://localhost:4317 (agent: `/ws`) | The local server: your projects and the agent |

Other scripts (from the repository root):

| Script                            | What it does                                                      |
| --------------------------------- | ----------------------------------------------------------------- |
| `bun run build`                   | Production build of the studio                                    |
| `bun run start`                   | Run the production build and the local server                     |
| `bun run typecheck`               | Type-check every workspace                                        |
| `bun run lint` / `bun run format` | Biome lint + format check / fix                                   |
| `bun test`                        | Unit tests                                                        |
| `bun run test:e2e`                | Browser tests (Playwright, starts the studio)                     |
| `bun run screenshots`             | Regenerate the showcase images (see [scripts](scripts/README.md)) |

The local server keeps your workspaces in `~/Vermilion` (`VERMILION_HOME` overrides it; each workspace is a folder, each project a subfolder). It accepts `--agent <omp|claude>` (or `STUDIO_AGENT`), `--model <pattern>`, `--thinking <level>` and `--no-image-gen` (run it alone with `bun --filter @design-studio/server dev`). Environment variables are listed in [`.env.example`](.env.example).

## Project structure

```
apps/
├─ web/                    Next.js studio app (React shell, global styles)
├─ server/                 Local server: projects on disk (HTTP API) and the agent bridge (WebSocket)
└─ docs/                   (planned) Documentation site
packages/
├─ editor-engine/          Editor engine (strict TypeScript)
│  ├─ engine/              Document model, geometry, styles, HTML serializer, history, autosave
│  ├─ editor/              Canvas interactions, panels, code editor, commands and shortcuts
│  ├─ io/                  Images, project files, exports
│  └─ agent/               Agent chat panel and the design tools it runs in the browser
├─ protocol/               Versioned, validated studio ↔ server messages
├─ document/               Project file format (*.studio.json), versioning and migrations
├─ workspace/              Workspaces and projects on disk: HTTP API contract and the server's folder store
├─ design-tools/           Design tools + system prompt shared by every agent
├─ agent-core/             Agent adapter interface
├─ agent-omp/              omp adapter
├─ agent-claude/           Claude Agent adapter (Claude Agent SDK, your own API key)
├─ config/                 Shared tsconfig presets
├─ mcp-server/             Stdio bridge to the local server's MCP endpoint (Claude Code, Cursor, Codex)
├─ deploy/                 Publishing to Vercel (REST API): what is uploaded, the build, the per-project site record
├─ code-projects/          (planned) Real Next.js/React/Tailwind projects for websites and apps
├─ renderer/               (planned) Headless rendering: thumbnails, CI, exports
├─ exporters/              (planned) PDF, print (bleed, CMYK), React components
├─ importers/              (planned) Figma, SVG, images
└─ ui/                     (planned) Shared React components for the studio shell
kits/                      (planned) Starter templates and agent know-how per design area
examples/designs/          Editable showcase designs made by the agent
tests/e2e/                 Browser tests (Playwright)
scripts/                   Maintenance scripts (showcase screenshots)
docs/                      Roadmap, architecture and screenshots
```

Folders marked _planned_ contain only a README describing the intended design; see the [roadmap](docs/ROADMAP.md).

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together.

## How the agent works

1. The studio connects to the local server over a WebSocket.
2. The server runs an omp session restricted to the design tools (`design_read`, `design_render`, `design_write`, `design_update`, `design_lint`, …) plus `web_search`, `todo` and `generate_image`.
3. When the agent calls a design tool, the call is sent to the browser tab, runs against the live document (so it gets undo, autosave and the code panel), and the result, including rendered images, goes back to the agent.

## Contributing

Contributions are welcome: bug fixes, features, agent adapters, design kits, exporters, docs and example designs.

The short version: branch from `dev`, open your pull request into `dev`, and the maintainer reviews and merges it. `main` is production and only receives releases from `dev`. The full workflow is in [CONTRIBUTING.md](CONTRIBUTING.md). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
