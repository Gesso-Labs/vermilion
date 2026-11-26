# Roadmap

Design Studio is an open-source, **HTML-native** design tool for designers and developers, with **bring-your-own AI agents**. What you design is real HTML/CSS, and for websites and apps it is a real Next.js/React project.

## Vision

- **Every kind of design work in one tool:** websites and web apps, app UI, social and ads, presentations, print, brand identity and graphics, all sharing one brand kit.
- **Two kinds of documents:**
  - **Canvas documents** for graphics, ads, print, slides and brand work. The studio's HTML document is the source of truth.
  - **Code projects** for websites and apps. The project's files (Next.js App Router, React, Tailwind) are the source of truth: the studio runs the project's dev server, shows it live on the canvas at several breakpoints, and turns visual edits into real code changes.
- **Any agent you already use:**
  - **omp** (default): any provider, including local models.
  - **Claude Agent:** Claude Agent SDK, using your own Anthropic API key. Anthropic doesn't allow third-party apps to offer claude.ai login, so the studio never uses a Claude subscription directly.
  - **External agents over MCP:** your own Claude Code (including with a Claude subscription), Cursor or Codex connect to the studio's design tools. Comes right after the Claude Agent adapter.
- **Kits** make the agent work like a specialist (web, app UI, social, slides, print, brand). Each kit adds knowledge, quality checks and templates.

## Phases

| Phase                                    | Goal                                  | Scope                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Foundation** ✅                     | A contributor-ready repo              | Monorepo; strict TypeScript engine; versioned protocol and project file format; tests; Biome; CI; license and community files                                                                                                                                                      |
| **1. Agents and onboarding**             | Pick an agent in two minutes          | Agent adapter interface (`detect`, `listModels`, `createSession`, a shared event stream); omp and Claude Agent adapters; permission model; first-run wizard (agent → model and effort → "What are you building?" → brand kit → first result); Settings → Agent; agent status badge |
| **2. Code projects: viewing**            | Open a real Next.js app in the studio | Create from a template (Next.js + Tailwind + shadcn/ui) or open a folder; run the project's dev server; live preview at breakpoints; click-to-source via a dev-only instrumentation plugin; routes as pages; code panel on real files                                              |
| **3. Code projects: editing**            | Visual edits that write real code     | Tailwind/style, text and structure edits applied through AST transforms; components panel with typed props; undo journal; agent with code and design tools; a branch and diff review per agent task; typecheck/build checks                                                        |
| **4. Bridges and outside agents**        | Connect everything                    | Canvas mockup → React components; website URL → components; studio as an MCP server for Claude Code, Cursor and Codex; deploy to Vercel or Netlify                                                                                                                                 |
| **5. More kits and production features** | Beyond websites                       | App UI kit with prototyping; slides; print (bleed, PDF); a brand kit shared across modes; batch fill and auto-resize for ads; components and design tokens on the canvas; version history; collaboration later                                                                     |
| **6. Release**                           | Easy adoption                         | `bunx create-design-studio`; Docker image; docs site with a gallery; v1.0                                                                                                                                                                                                          |

## Principles

- **The design is the code.** No lossy export step for the web.
- **Agents are interchangeable.** Design tools are defined once and adapted per agent.
- **Untrusted input is validated.** Protocol messages, project files and agent tool arguments go through schemas.
- **Local first.** Everything runs on your machine; credentials stay there.

Ideas and feedback are welcome in [issues](https://github.com/el-noir/studio/issues).
