# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Monorepo layout: `apps/web`, `apps/server`, `packages/editor-engine`, `packages/protocol`, `packages/document`.
- `packages/protocol`: versioned, validated message schemas between the web app and the local server. The web app refuses to talk to an agent server with a different protocol version.
- `packages/document`: versioned project file format (v2: pages of artboards) with automatic migration of v1 files.
- Unit tests, Biome linting and formatting, and GitHub Actions CI.
- Open-source project files: license, contributing guide, code of conduct, security policy, issue and pull request templates, roadmap and architecture docs.
- Structure for bring-your-own agents: `packages/design-tools` (design tools and system prompt shared by every agent), `packages/agent-core` (adapter interface), `packages/agent-omp` (omp adapter) and `packages/config` (shared tsconfig presets).
- Browser tests with Playwright in `tests/e2e` (`bun run test:e2e`), run in CI.
- `scripts/screenshots.ts` (`bun run screenshots`) regenerates the showcase images from the example designs.
- README-only folders describing planned work: `apps/docs`, `packages/mcp-server`, `packages/code-projects`, `packages/renderer`, `packages/exporters`, `packages/importers`, `packages/ui` and `kits/`.
- Claude Agent adapter (`packages/agent-claude`): run the design agent on the Claude Agent SDK with your own Anthropic API key. The agent only gets the design tools, web search and a task list.
- First-run onboarding: choose an agent, model and effort, what you're making (with real formats) and your brand kit, then get a first design from the agent, with a live preview throughout.
- Switch agents inside Vermilion (status badge in the top bar, Agent settings), and save an Anthropic API key on your computer; the key is checked with Anthropic before use.
- Brand kit (name, colors, fonts, logo) that the agent receives with every prompt.
- Monochrome design system (`docs/DESIGN_SYSTEM.md`) applied across Vermilion: neutral greys, borders instead of shadows, Lucide icons and quiet motion.
- Workspaces: projects are folders on your computer (`~/Vermilion`, `VERMILION_HOME` overrides) served by the local server's `/api` routes. Home with recent projects and format shortcuts, All projects with search, sorting and rename/duplicate/delete, a workspace switcher, and a Ctrl+K command palette.
- Canvas projects open at their own address, autosave to disk with thumbnails, show their save state in the top bar and warn when another tab changed the project.
- One-click import of the design that earlier versions autosaved in the browser.
- Website projects: real Next.js + Tailwind CSS projects created from a Landing page or Blank template. Vermilion runs each project's dev server and shows it live in Mobile, Tablet and Desktop frames, with pages, files and a code dock that saves to disk.
- Agent code tools for websites: read, write and edit files, list pages, screenshot routes at several widths and run checks, all kept inside the project. Website thumbnails are rendered from the running site.
- Home asks "What do you want to make?" and starts a project with the prompt; format cards show small visual previews, with more formats (YouTube thumbnail, LinkedIn banner, email header, business card) and website templates.
- The website editor is live: the file tree, page list, dev server and preview follow every change the agent, you or another program makes. The preview shows setup steps, an "Updating" bar and compile errors with a link to the line and "Ask the agent to fix it".
- Website projects put the agent on the left and switch the main area between Preview and Code (Alt+1 / Alt+2); the code dock is gone.
- Web app projects from a Dashboard or CRM template: real Next.js apps with local data and a store saved in the browser, so they run with no backend. A Screens view (Alt+3) maps every screen and the links between them, and the agent's instructions cover building apps.
- Images, videos and packages in websites and web apps: the agent saves real product photos, generated images (or free stock photos when no image model is set up) and your attachments into `public/` with `code_add_media`, lists your media with `code_list_media`, and installs packages while the site runs with `code_add_package`. Add your own media with Add media or drag and drop, view it in the Code view and hand it to the agent with Use in the site. The agent's instructions gain imagery, motion and 3D, and art direction guides.
- Vermilion is an MCP server: `http://localhost:4317/mcp` (and a stdio bridge in `packages/mcp-server`) gives Claude Code, Cursor, Codex and other MCP clients the built-in agents' design and code tools plus project tools, and Vermilion shows their work live as its own turn in the agent panel. Agent settings explain how to connect each client.
- `vermilion-mcp` on npm (`npx -y vermilion-mcp`): the stdio bridge runs on plain Node, starts Vermilion itself when `VERMILION_DIR` points to a checkout, and when Vermilion isn't running still connects with a `vermilion_setup` tool, then switches to the full tools once it starts. It's listed in the official MCP Registry as `io.github.Gesso-Labs/vermilion`.
- Website examples in `examples/websites` (MONS, Blendy, Vermilion's landing page), shown in motion in the README and in Home's Made with Vermilion.
- Publish websites and web apps to Vercel from the editor's top bar: connect with a Vercel token (saved on your computer, checked with Vercel, never sent to the browser; also in Agent settings › Publishing), then publish, follow the upload and build, and get the live address. Publishing again updates the same site, the button shows when the project changed since, and a failed build shows its first error with Ask the agent to fix it. `VERCEL_API_URL` points the server at another API (the tests use a fake one).
- A library of tested motion components in `kits/web-motion` (smooth scroll, pinned scroll story, 3D product stage, product carousel ring, split-text reveal, marquee, video hero, horizontal scroll gallery, image-sequence scrub, WebGL image trail, stacked cards, magnetic parallax, page transitions, drag slider) and art-direction guides for type, photography and product colour. The agent finds and adds them with `skill_list`, `skill_read` and `skill_add`, the website editor previews them in a Library panel, and a Library toggle in the chat decides whether the agent may use them on its own.
- The agent panel shows what the agent is doing while it happens ("Writing components/Hero.tsx · 56 lines"), keeps one conversation per project that survives restarts, and shows the same run in every tab.
- HIVEN and Gelato Lab in `examples/websites`, the README and Home's Made with Vermilion.

### Changed

- The editor engine is now strict TypeScript.
- The agent server accepts the web app from any `localhost` port by default (`STUDIO_ORIGINS` pins explicit origins).
- `apps/agent-server` is now `apps/server` (`@design-studio/server`): it serves the workspace API next to the agent WebSocket.
- The agent panel is calmer: the agent's steps are grouped into one line with a summary, thinking is collapsed to "Thought for N s", screenshots show as thumbnails, and each run ends with one line of time, cost and changes. The model and effort live in a small popover in the panel header, and messages typed during a run steer it.
- Parallel edits by the agent to the same file no longer fail with "changed elsewhere".
- The showcase project files moved from `docs/designs` to `examples/designs`.

## [0.1.0] - 2026-11-25

### Added

- HTML/CSS design studio: canvas with shapes, text, images, vectors and HTML blocks; layers, properties and live code panels; undo/redo; autosave; PNG/JPG/SVG/HTML export.
- Design agent built on the omp SDK with design tools for reading, rendering, editing, arranging and quality-checking designs, and for finding and placing real product photos.
