# apps/docs: documentation site

**Status:** Planned (phase 6, Release), see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

The public documentation site: getting started, using the studio, choosing and configuring an agent, kits, the project file format, and a gallery of designs made with the agent.

## Intended design

- A static site (Next.js, like `apps/web`) built from Markdown/MDX pages in this folder, deployable to any static host.
- Guides: install, first design, agents (omp, Claude Agent, external agents over MCP), kits, exporting, keyboard shortcuts.
- Reference pages generated from the source: design tool names and arguments (`packages/design-tools`), protocol messages (`packages/protocol`), the `*.studio.json` format (`packages/document`).
- A gallery fed by `examples/designs` and `docs/screenshots`, with the prompt, model and cost of each design.
- The existing `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` move here as pages (with redirects from GitHub).

## Contributing

Open an issue to agree on the framework and page structure first, then start with a `package.json` named `@design-studio/docs`, a `dev`/`build`/`typecheck` script and the getting-started page. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
