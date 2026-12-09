# @design-studio/mcp-server: use Vermilion from your coding agent

Vermilion is an MCP server, so the agent you already use (Claude Code, Cursor, Codex or any other [Model Context Protocol](https://modelcontextprotocol.io) client) can design canvas projects and build websites and web apps in Vermilion with the same tools as the built-in agents. You watch it happen live in the studio. It works with a Claude subscription too: Claude Code brings its own model, Vermilion brings the tools.

The endpoint is part of the Vermilion server: **`http://localhost:4317/mcp`** (Streamable HTTP). This package is a small stdio bridge to it, `vermilion-mcp`, for clients that only speak stdio.

## Setup

Start Vermilion first (`bun run dev` in the repository) and keep it running.

**Claude Code**

```sh
claude mcp add --transport http vermilion http://localhost:4317/mcp
```

**Cursor**: in `.cursor/mcp.json` (one project) or `~/.cursor/mcp.json` (every project):

```json
{
	"mcpServers": {
		"vermilion": { "url": "http://localhost:4317/mcp" }
	}
}
```

**Codex**: `codex mcp add vermilion --url http://localhost:4317/mcp`, or in `~/.codex/config.toml`:

```toml
[mcp_servers.vermilion]
url = "http://localhost:4317/mcp"
# Starting a site's dev server for a first screenshot can take longer than Codex's default 60 s.
tool_timeout_sec = 600
```

**Any stdio client**: run the bridge from your Vermilion checkout as the server command:

```sh
bun packages/mcp-server/src/index.ts
```

Set `VERMILION_URL` to the full MCP URL when the server runs elsewhere (for example `http://localhost:4470/mcp`). Once the package is published, `bunx @design-studio/mcp-server` does the same from anywhere. For Codex over stdio (use the absolute path of your checkout):

```toml
[mcp_servers.vermilion]
command = "bun"
args = ["/path/to/vermilion/packages/mcp-server/src/index.ts"]
tool_timeout_sec = 600
```

## How it works

- **Tools**: `vermilion_list_projects`, `vermilion_create_project`, `vermilion_open_project` and `vermilion_guide`, plus every design tool (`design_*`, `find_product_images`) and code tool (`code_*`, `site_*`) under the same names the built-in agents use. Renders and screenshots come back as image content.
- **One project per session**: `vermilion_open_project` (or `vermilion_create_project`) sets the session's project and returns its studio URL (`http://localhost:3001/p/<workspace>/<project>`). Several sessions can work at once, each on its own project.
- **Guide**: the `initialize` instructions say how to start; `vermilion_guide` (a tool and a prompt) returns the built-in agent's full guide for the open project's type.
- **Code tools** run in the server, like the built-in agents': files they write show up in the studio as the agent's, and the preview recompiles live.
- **Design tools** run in the studio tab that has the canvas project open (the most recently active one). With no such tab, the tool says which URL to open; while the studio's own agent works on the project, it asks to wait.
- **Live in the studio**: tabs with the project open see the outside agent's steps in the agent panel ("Claude Code is working") and whether it is connected.

## Security

The server listens on 127.0.0.1 only. Requests that carry an `Origin` header (browsers) must come from an allowed studio origin (`STUDIO_ORIGINS`), and the `Host` header must be the loopback, so other websites can't reach the tools (DNS rebinding). Tools reach the user's Vermilion projects only: no shell, and files only inside the open code project.
