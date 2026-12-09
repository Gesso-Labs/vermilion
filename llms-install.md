# Installing Vermilion's MCP server

These steps are for an AI agent (Cline, Claude Code, Cursor, Codex) setting up Vermilion's MCP server for a user. Vermilion is a local studio app: the MCP server (`vermilion-mcp` on npm) connects your agent to it, so Vermilion itself has to be installed and running on the same computer.

## 1. Install Bun

Vermilion runs on [Bun](https://bun.sh) 1.3 or later. Check with `bun --version`; if it's missing:

- macOS / Linux: `curl -fsSL https://bun.sh/install | bash`
- Windows (PowerShell): `powershell -c "irm bun.sh/install.ps1 | iex"`

## 2. Get Vermilion

```sh
git clone https://github.com/Gesso-Labs/vermilion
cd vermilion
bun install
```

## 3. Add the MCP server

Add this to the agent's MCP settings (for Cline: `cline_mcp_settings.json`), with `VERMILION_DIR` set to the absolute path of the folder cloned in step 2:

```json
{
	"mcpServers": {
		"vermilion": {
			"command": "npx",
			"args": ["-y", "vermilion-mcp"],
			"env": {
				"VERMILION_DIR": "/absolute/path/to/vermilion"
			}
		}
	}
}
```

With `VERMILION_DIR` set, the MCP server starts Vermilion itself when it isn't running. The user can also start it by hand with `bun run dev` in that folder; the studio opens at http://localhost:3000 (or the next free port) and its server at http://localhost:4317.

## 4. Check it works

Call `vermilion_list_projects`. It lists the user's workspaces and projects (a new install has an empty "My workspace"). If the server isn't up yet, the only tool is `vermilion_setup`, which says what's missing; it switches to the full tools as soon as Vermilion answers.

Then call `vermilion_guide` before designing or building, and `vermilion_open_project` to work in a project. The user can watch the agent work live in the studio.

## Options

- `VERMILION_URL`: Vermilion's MCP endpoint when it isn't the default `http://localhost:4317/mcp`.
- No Claude Code, Cursor or Codex? Vermilion also has built-in agents: see the [README](README.md).
