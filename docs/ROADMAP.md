# Roadmap

Vermilion is an open-source studio to **design and build** with **the AI agent you already use**, for designers and developers. Everything you make is real code you own, and websites and apps are real Next.js/React projects.

## Vision

- **Every kind of design work in one tool:** websites and web apps, app UI, social and ads, presentations, print, brand identity and graphics, all sharing one brand kit.
- **Two kinds of documents:**
  - **Canvas documents** for graphics, ads, print, slides and brand work. The studio's document is the source of truth.
  - **Code projects** for websites and apps. The project's files (Next.js App Router, React, Tailwind) are the source of truth: the studio runs the project's dev server, shows it live on the canvas at several breakpoints, and turns visual edits into real code changes.
- **Any agent you already use:**
  - **omp** (default): any provider, including local models.
  - **Claude Agent:** Claude Agent SDK, using your own Anthropic API key. Anthropic doesn't allow third-party apps to offer claude.ai login, so the studio never uses a Claude subscription directly.
  - **External agents over MCP:** your own Claude Code (including with a Claude subscription), Cursor or Codex connect to the studio's design tools. Comes right after the Claude Agent adapter.
- **Kits** make the agent work like a specialist (web, app UI, social, slides, print, brand). Each kit adds knowledge, quality checks and templates.

## Phases

| Phase                                    | Goal                                                          | Scope                                                                                                                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Foundation** ✅                     | A contributor-ready repo                                      | Monorepo; strict TypeScript engine; versioned protocol and project file format; tests; Biome; CI; license and community files                                                                     |
| **1. Agents and onboarding** ✅          | Pick an agent in two minutes                                  | Agent adapter interface; omp and Claude Agent adapters; switching agents in the app; API keys saved on your machine; first-run onboarding; Agent settings; status badge; monochrome design system |
| **2. Workspaces, websites and apps**     | Projects on your computer, websites and web apps as real code | See [Phase 2](#phase-2-workspaces-websites-and-apps) below                                                                                                                                        |
| **3. Bridges and outside agents**        | Connect everything                                            | Studio as an MCP server for Claude Code, Cursor and Codex; website URL → components; deploy to Vercel or Netlify                                                                                  |
| **4. More kits and production features** | Beyond websites                                               | Design systems; slides; print (bleed, PDF); batch fill and auto-resize for ads; version history                                                                                                   |
| **5. Release**                           | Easy adoption                                                 | `bunx create-vermilion`; Docker image; docs site with a gallery; v1.0                                                                                                                             |

## Phase 2: workspaces, websites and apps

Shipped in this order, each as its own pull request into `dev`:

| Step                        | What ships                                                                                                                                                                                                                                                                                        | Key packages                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| **2A Workspace foundation** | A local server; workspaces and projects stored as folders on your computer (`~/Vermilion`); a sidebar shell with Home, All projects and recent items; project thumbnails; a command palette (Ctrl+K); today's canvas becomes a "canvas project"                                                   | `apps/server`, `packages/workspace`, `packages/ui`  |
| **2C Websites**             | Next.js + Tailwind templates; a runner for each project's dev server; live preview in device frames; a pages panel; agent code tools that check their work with screenshots                                                                                                                       | `packages/code-projects`, `packages/renderer`       |
| **2D Live website editor**  | The editor follows the agent as it works: a live file tree, page list and dev server state; compiling and error states with "Ask the agent to fix it"; the agent on the left with a Preview / Code switch; a calmer agent panel that groups the agent's steps                                     | `apps/server`, `packages/code-projects`, `apps/web` |
| **2E Web apps**             | Web-app and dashboard templates with local data, screen flows and navigation between screens                                                                                                                                                                                                      | `packages/code-projects`                            |
| **2F Rich websites**        | Sites with real images, video, motion and 3D: generated images and real product photos saved into the site; a tool for the agent to add packages (installs live); motion and 3D know-how (GSAP, Motion, React Three Fiber); your own videos as backgrounds; art direction for an award-level look | `packages/design-tools`, `packages/code-projects`   |

Not in Phase 2, on purpose:

- **2B Design systems** (design system pages, creating one from a website, URL or PDF, token export) waits until after websites ship. The brand kit from onboarding covers the basics until then.
- **Native mobile apps** come later. Web apps first.
- **Visual code editing** (clicking an element in the preview to edit it, canvas designs → React) is dropped. You change websites and apps by asking the agent, and the Code view is there when you want to edit by hand.
- **Generated video** comes later. 2F uses your own video files.
- **Teams and shared workspaces** come later. Workspaces are single-user and local first, designed so sync can be added.

## Principles

- **The design is the code.** No lossy export step for the web.
- **Agents are interchangeable.** Design tools are defined once and adapted per agent.
- **Untrusted input is validated.** Protocol messages, project files and agent tool arguments go through schemas.
- **Local first.** Everything runs on your machine; credentials stay there.

Ideas and feedback are welcome in [issues](https://github.com/Gesso-Labs/vermilion/issues).
