# packages/importers: bring designs in

**Status:** Planned, see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

Turn files from other tools into editable Vermilion layers, so existing work can be continued in Vermilion and by its agents.

## Intended design

- One interface per source: `import(input, options) => Promise<ProjectFile>`, producing a validated `@design-studio/document` project made of Vermilion's layer types (`text`, `rect`, `ellipse`, `line`, `image`, `vector`, `group`, `html`).
- **Figma:** frames from a Figma file (REST API with the user's own token, or an exported `.fig`/JSON) mapped to layers, with auto-layout flattened to absolute positions.
- **SVG:** shapes, paths and text to vector and text layers, keeping groups.
- **Images:** PSD/PNG/JPG with layers where available, otherwise a single image layer.
- Website URL → components belongs to `packages/code-projects`, not here.

## Contributing

SVG import is the smallest useful slice and needs no credentials. Open an issue first. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
