# Architecture

Vermilion has two processes: the **studio** (a Next.js app running in your browser) and the **local server** (a Bun process on port 4317). The server keeps workspaces and projects as folders on your computer (`~/Vermilion`, served over HTTP under `/api`) and runs an AI agent connected to the studio over one WebSocket (`/ws`).

```mermaid
flowchart LR
  subgraph Browser["Browser · apps/web"]
    UI["React shell"] --> ENG["Editor engine<br/>packages/editor-engine"]
    ENG --> TOOLS["In-browser design tools<br/>(read, render, write, lint…)"]
  end
  subgraph Server["Local server · apps/server"]
    API["/api + origin check"] --> FS["Workspace folders<br/>packages/workspace"]
    WS["WebSocket + origin check"] --> SES["Agent session (omp SDK)"]
    SES --> DT["Design tool definitions"]
    DT --> IMG["Image search & download"]
  end
  ENG <-->|"packages/protocol (versioned, validated)"| WS
  UI <-->|"HTTP JSON (packages/workspace schemas)"| API
  DT -->|"tool_call"| TOOLS
  TOOLS -->|"tool_result (text + images)"| DT
```

## Packages

| Package                  | What it does                                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`               | Next.js App Router app. Renders the studio's static shell once; the editor engine takes over the DOM after load.                                                                                                     |
| `apps/server`            | Serves the workspace API (projects on disk) and runs the agent: loads the agent SDK, creates a session restricted to design tools plus `web_search`, `todo` and `generate_image`, and forwards events to the studio. |
| `packages/editor-engine` | The editor: document model and geometry, canvas interactions, layers/properties/code panels, file I/O and export, and the agent's in-browser design tools.                                                           |
| `packages/protocol`      | Zod schemas for every studio ↔ server message, plus `PROTOCOL_VERSION`.                                                                                                                                              |
| `packages/document`      | The `*.studio.json` project file format, its version and migrations.                                                                                                                                                 |
| `packages/workspace`     | Zod schemas and the HTTP API contract for workspaces and projects; `/server` is the folder store (registry, slugs, atomic writes, trash).                                                                            |
| `packages/design-tools`  | Design tools and the system prompt shared by every agent; `/server` validates tool arguments and runs server-side tools (image search and download).                                                                 |
| `packages/agent-core`    | The agent adapter interface (`AgentProvider`, `AgentSession`, shared event stream).                                                                                                                                  |
| `packages/agent-omp`     | The omp adapter.                                                                                                                                                                                                     |
| `packages/agent-claude`  | The Claude Agent adapter (Claude Agent SDK, using your own Anthropic API key; never a claude.ai login).                                                                                                              |
| `packages/config`        | Shared tsconfig presets.                                                                                                                                                                                             |

Other folders:

```
examples/designs/   Editable showcase designs (opened by the unit and browser tests)
examples/websites/  Complete sites the agent built (MONS, Blendy, Vermilion's landing page)
packages/mcp-server/ vermilion-mcp: stdio bridge to the local server's MCP endpoint (published to npm)
tests/e2e/          Browser tests of the whole studio (Playwright, *.e2e.ts)
scripts/            Maintenance scripts (showcase screenshots)
apps/docs/, packages/{exporters,importers,ui}/, kits/
                    Planned: README only, describing the intended design (see ROADMAP.md)
```

## The document model

A canvas document is an artboard element (`<div id="artboard">`) whose children are **layers**: absolutely positioned HTML elements with inline styles, typed by `data-type` (`text`, `rect`, `ellipse`, `line`, `image`, `vector`, `group`, `html`). Groups contain layers. The DOM _is_ the document:

- **History** stores artboard HTML snapshots.
- **The code panel** edits the same HTML.
- **Exports** serialize it.

Project files (`packages/document`) store pages of artboards. The editor currently edits the first artboard of the first page; multi-page editing is on the roadmap.

## The editor engine

All modules share one namespace object, `S`, defined in `engine/core.ts`. Each module attaches its API to `S` and declares those members by augmenting the `Studio` interface, so the whole namespace is statically typed. `src/index.ts` imports the modules in dependency order and exports `startStudio()`.

Rendering is event-driven: changes call `S.invalidate(parts)`, and the panels redraw on the next animation frame. Every committed change goes through `S.commit()`, which records history and schedules an autosave to IndexedDB.

## How an agent run works

1. The user sends a prompt from the agent panel. The studio adds context (artboard size, selection) and any reference images.
2. The server validates the message and passes it to the omp session.
3. When the model calls a design tool, the server sends a `tool_call` to **the tab that sent the prompt**. The tool runs against the live document, so it gets undo, autosave and the code panel for free, and returns text plus rendered images.
4. Session events (text, thinking, tool start/end, cost) stream back to every connected tab.

## Security boundaries

- The server binds to `127.0.0.1` and accepts only allowed studio origins, on the WebSocket and on every `/api` route (requests without an Origin get only `/health`).
- Every incoming message is validated with `packages/protocol`, and every API body with `packages/workspace`.
- Project paths are resolved inside their workspace folder; ids are slugs that can't contain path separators.
- In canvas mode the agent has no shell or file-system tools.

See [SECURITY.md](../SECURITY.md) for details.
