# packages/renderer: headless rendering

**Status:** Planned, see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

Render designs without an open studio tab: project thumbnails, gallery and README images, visual regression checks in CI, server-side exports and batch rendering for ads (batch fill, auto-resize).

## Intended design

- `render(project, { page?, artboard?, format: "png" | "jpg" | "pdf", scale })` returning bytes, taking a parsed `@design-studio/document` project.
- A headless Chromium (Playwright) loads the artboard HTML with the same base CSS and embedded Google Fonts the studio uses, so output matches the studio's own export pixel for pixel.
- A CLI: `bunx @design-studio/renderer examples/designs/*.studio.json --out out/`.
- Used by `scripts/screenshots.ts` (which today drives a running studio), `packages/exporters` and future visual tests in `tests/e2e`.

## Contributing

Start by extracting the artboard base CSS and font embedding the studio uses (`packages/editor-engine/src/io/files.ts`) into something both the studio and a headless page can share, then render one example to PNG. Open an issue first. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
