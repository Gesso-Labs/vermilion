# vermilion-mcp

**Design it. Build it. One open-source studio, with the AI agent you already use.**

[Vermilion](https://github.com/Gesso-Labs/vermilion) is an open-source studio where you and your AI agent design and build together: social posts, ads, slides and brand graphics on a canvas, and websites and web apps as real Next.js projects. This package connects the coding agent you already use (Claude Code, Cursor, Codex or any other [Model Context Protocol](https://modelcontextprotocol.io) client) to it, so the agent designs and builds in Vermilion with the same tools as its built-in agents while you watch it work live in the studio. It works with a Claude subscription too: Claude Code brings the model, Vermilion brings the tools.

`vermilion-mcp` is a small stdio MCP server that forwards to the Vermilion server running on your computer (`http://localhost:4317/mcp`).

## Requirements

- [Node.js](https://nodejs.org) 20 or newer (for `npx`).
- Vermilion running locally. To install and start it (it needs [Bun](https://bun.sh)):

  ```sh
  git clone https://github.com/Gesso-Labs/vermilion && cd vermilion && bun install && bun run dev
  ```

  Or set `VERMILION_DIR` to your checkout and `vermilion-mcp` starts Vermilion itself when it isn't running.

Without Vermilion running, the server still connects: it offers one tool, `vermilion_setup`, which says how to install and start Vermilion. Once Vermilion answers, its tools show up in the same session, without restarting your agent.

## Setup

**Claude Code**

```sh
claude mcp add vermilion -- npx -y vermilion-mcp
```

Or connect to Vermilion's HTTP endpoint directly (no package; Vermilion must be running):

```sh
claude mcp add --transport http vermilion http://localhost:4317/mcp
```

On native Windows, wrap `npx` in `cmd /c`: `claude mcp add vermilion -- cmd /c npx -y vermilion-mcp`.

**Cursor**: in `.cursor/mcp.json` (one project) or `~/.cursor/mcp.json` (every project):

```json
{
	"mcpServers": {
		"vermilion": { "command": "npx", "args": ["-y", "vermilion-mcp"] }
	}
}
```

(or `"vermilion": { "url": "http://localhost:4317/mcp" }` for the HTTP endpoint).

**Codex**: in `~/.codex/config.toml`:

```toml
[mcp_servers.vermilion]
command = "npx"
args = ["-y", "vermilion-mcp"]
# Starting a site's dev server for a first screenshot can take longer than Codex's default 60 s.
tool_timeout_sec = 600
```

(or `url = "http://localhost:4317/mcp"` instead of `command` and `args`).

**Any other stdio client**: run `npx -y vermilion-mcp` as the server command.

## Environment variables

| Variable        | Default                     | What it does                                                                                                                                                |
| --------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VERMILION_URL` | `http://localhost:4317/mcp` | The Vermilion server's MCP endpoint, when it runs on another port (for example `http://localhost:4470/mcp`).                                                |
| `VERMILION_DIR` | (none)                      | Your Vermilion checkout. When Vermilion isn't running, `vermilion-mcp` starts it there (`bun run dev`, output in the OS temp folder's `vermilion-dev.log`). |

Set them in your client's MCP config, for example `claude mcp add vermilion -e VERMILION_DIR=/path/to/vermilion -- npx -y vermilion-mcp`, `"env": { "VERMILION_DIR": "/path/to/vermilion" }` in Cursor, or `env = { VERMILION_DIR = "/path/to/vermilion" }` in Codex.

## Tools

- **Projects**: `vermilion_list_projects`, `vermilion_create_project` and `vermilion_open_project`. Each session works on one project at a time, and opening it returns its studio URL (`http://localhost:3001/p/<workspace>/<project>`); several sessions can work at once, each on its own project.
- **Guide**: `vermilion_guide` (a tool and a prompt) returns the built-in agent's guide for the open project's type.
- **Canvas designs**: `design_*` tools and `find_product_images`. They run in the studio tab that has the project open; renders come back as images.
- **Websites and web apps**: `code_*` and `site_*` tools. They run in the Vermilion server: files they write show up in the studio, the preview updates live, and screenshots come back as images.

The studio shows the agent's work as its own turn in the agent panel ("Claude Code is working").

## How it works

The server forwards every MCP message to Vermilion unchanged, so Vermilion sees your client's own name and your client sees Vermilion's tools, prompts and instructions. When Vermilion restarts, it opens a new session for you without your agent noticing.

Vermilion listens on 127.0.0.1 only, and rejects browser requests from origins other than the studio, so other websites can't reach the tools. The tools reach your Vermilion projects only: no shell, and files only inside the open code project.

## Development

In a Vermilion checkout, run the server from source with `bun packages/mcp-server/src/index.ts`. `bun run build` (in `packages/mcp-server`) bundles it into `dist/index.js`, the Node script that gets published; `bun test` runs its tests.

## Links

- Vermilion: https://github.com/Gesso-Labs/vermilion
- Issues: https://github.com/Gesso-Labs/vermilion/issues
- License: MIT
