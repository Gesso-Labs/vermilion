# kits: design areas

**Status:** Planned (phase 5, More kits), see [docs/ROADMAP.md](../docs/ROADMAP.md). This folder has no kits yet.

## Purpose

Kits make the agent work like a specialist in one design area, and give users starter templates for it. Planned kits: **ads**, **social**, **slides**, **print**, **brand** and **app UI** (websites and web apps are covered by code projects).

## Intended design

One folder per kit (`kits/ads`, `kits/social`, …), each with:

- `kit.json`: id, name, description, the artboard presets it offers (for example 1080×1350 feed, 1080×1920 Story) and which files below it uses.
- `prompt.md`: knowledge added to the agent's system prompt (on top of `DESIGN_SYSTEM_PROMPT` from `packages/design-tools`): conventions, safe zones, typography and layout rules for that area.
- `checks`: extra quality checks run by `design_lint` (for example Story safe zones, minimum print text size, bleed).
- `templates/*.studio.json`: starter designs, opened like any project file.

A brand kit (colors, fonts, logos) is shared across every kit and mode.

## Contributing

The ads kit is the closest to what the agent already does (see `examples/designs`): a good first kit is its presets, prompt and a few templates. Open an issue to agree on the `kit.json` shape first. See [CONTRIBUTING.md](../CONTRIBUTING.md).
