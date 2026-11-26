# packages/exporters: production exports

**Status:** Planned (phases 4 and 5), see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

Exports beyond the studio's built-in PNG, JPG, SVG and HTML page: documents for print and code for developers.

## Intended design

- One interface per format: `export(project, options) => Promise<{ filename, bytes }>`, registered by id so the studio's Export dialog can list them.
- **PDF:** vector text and shapes, multi-page from a project's pages, fonts embedded.
- **Print:** bleed and crop marks, CMYK conversion with an ICC profile, minimum resolution checks for images.
- **React components:** a canvas mockup turned into typed React + Tailwind components (the "canvas mockup → React components" bridge).
- Raster and PDF output built on `packages/renderer`.

## Contributing

PDF export of a single artboard is a good first slice. Open an issue to agree on the library and the options shape. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
