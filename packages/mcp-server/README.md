# packages/mcp-server: design tools over MCP

**Status:** Planned (phase 4, Bridges and outside agents), see [docs/ROADMAP.md](../../docs/ROADMAP.md). This folder has no code yet and is not a workspace package until it gets a `package.json`.

## Purpose

Let the agents people already use (Claude Code, Cursor, Codex and any other [Model Context Protocol](https://modelcontextprotocol.io) client) design in the studio. The studio becomes an MCP server; the external agent calls the same design tools the built-in agents use.

## Intended design

- A Bun process speaking MCP over stdio (and optionally Streamable HTTP on `127.0.0.1`), started with `bunx @design-studio/mcp-server`.
- Tools come straight from `@design-studio/design-tools`: every `AgentTool` in `DESIGN_TOOLS` becomes an MCP tool (name, description, JSON Schema from its zod `input`), and calls run through `createToolExecutor(callStudio)`, so validation and the studio bridge are shared with the omp and Claude Agent adapters.
- `callStudio` reaches the open studio tab over the existing WebSocket (`packages/protocol`); `design_render` results come back as MCP image content.
- `DESIGN_SYSTEM_PROMPT` is exposed as an MCP prompt, and the current design as a resource.
- Same security rules as the agent server: localhost only, allowed studio origins, validated messages, no file-system access through the tools.
- Setup snippets for Claude Code (`claude mcp add`), Cursor and Codex in the docs.

## Contributing

Start with a proof of concept that lists `DESIGN_TOOLS` over stdio with `@modelcontextprotocol/sdk` and forwards one tool (`design_read`) to a running studio. Open an issue first to agree on how the server finds and pairs with the studio tab. See [CONTRIBUTING.md](../../CONTRIBUTING.md).
