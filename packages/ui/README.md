# packages/ui: shared React components

**Status:** Planned, see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

React components for the studio shell (`apps/web`) and the docs site (`apps/docs`): the parts that are new React UI rather than engine-owned DOM.

## Intended design

- Building blocks: buttons, menus, dialogs, selects, tabs, toasts, icons, matching the studio's current look and its CSS variables.
- Screens that the onboarding and settings work needs: the first-run wizard (agent → model and effort → "What are you building?" → brand kit → first result), Settings → Agent, and the agent status badge.
- Accessible by default (keyboard, focus, ARIA), no runtime CSS-in-JS.
- Today the shell is static React with the editor engine owning the DOM (`packages/editor-engine`); components move here only when React owns them.

## Contributing

Start with the components the agent settings screen needs, and open an issue to agree on the styling approach first. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
