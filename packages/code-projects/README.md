# packages/code-projects: websites and apps as real code

**Status:** Planned (phases 2 and 3, Code projects), see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

For websites and web apps, the source of truth is a real project on disk (Next.js App Router, React, Tailwind), not the canvas HTML. This package lets the studio open, preview and visually edit such a project, writing real code changes.

## Intended design

- **Projects:** create from a template (Next.js + Tailwind + shadcn/ui) or open an existing folder; detect the package manager and run the project's own dev server.
- **Preview:** the running app shown live on the canvas at several breakpoints; routes listed as pages.
- **Click-to-source:** a dev-only instrumentation plugin tags rendered elements with their source file and position, so selecting on the canvas opens the right JSX in the code panel.
- **Edits:** Tailwind classes, text and structure changes applied through AST transforms (not string replacement), recorded in an undo journal.
- **Components panel** with typed props read from the project's TypeScript.
- **Agent support:** code and design tools for agents, each agent task on its own branch with a diff to review, and typecheck/build checks before accepting.

## Contributing

Phase 2 (viewing) comes first: open an issue to discuss the dev-server runner and the instrumentation plugin before writing code. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
