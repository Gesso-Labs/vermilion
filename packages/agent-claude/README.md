# @design-studio/agent-claude

The **Claude Agent** adapter: runs the studio's design agent on the [Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview) with your own Anthropic API key. It implements `AgentProvider` from `@design-studio/agent-core` (`claudeProvider`, id `claude`).

## Setup

1. Create an API key at [console.anthropic.com](https://console.anthropic.com/settings/keys) and give it to the agent server, either in the studio (**Agent settings** or the setup flow: the key is saved on the server's machine in `~/.vermilion/agent-server.json`, never in the browser) or in the server's environment, which wins over a saved key:

   ```sh
   # macOS / Linux
   export ANTHROPIC_API_KEY=sk-ant-...
   # Windows (PowerShell)
   $env:ANTHROPIC_API_KEY = "sk-ant-..."
   ```

2. `bun install` at the repo root. Nothing else is needed: the SDK spawns a native agent binary that ships as an optional per-platform npm package (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`, e.g. `claude.exe` from `…-win32-x64` on Windows). You do not need Node.js, Git Bash or a global install of any Anthropic CLI. If your package manager skipped optional dependencies, `detect()` reports the missing binary.

Only that API key is used. A claude.ai login, subscription, OAuth token or Bedrock/Vertex/Foundry setting on the same machine is never picked up (see Isolation).

`detect(context)` takes the key from `ANTHROPIC_API_KEY`, else from `context.apiKeys.anthropic` (the saved key), and reports it in `apiKey` (`set`, `source`, and where to get one). Without a key it is _unavailable_ with "Add your Anthropic API key (console.anthropic.com) to use the Claude Agent." With one, it checks the key once with a Models API call (6 s timeout; the answer is cached per key for the life of the process): a rejected key (401/403) makes it _unavailable_ with "That API key was rejected. Check it at console.anthropic.com."; when the API can't be reached it stays _available_ and says the key couldn't be verified (checked again on the next `detect`). Otherwise the detail is the SDK version.

## What the agent gets

- **The design tools** (`design_read`, `design_render`, `design_write`, …), served by an in-process MCP server (`createSdkMcpServer`). The model sees them as `mcp__studio__<name>`; a short note appended to the system prompt maps the plain names the prompt uses, and the studio always shows the plain names. Every call goes through the session's `ToolExecutor`; failures come back to the model as MCP `isError` results. Images in results reach the model.
- **`WebSearch`**, for finding products, references and photos.
- **The task list** (`TaskCreate`, `TaskUpdate`, `TaskList`, `TaskGet`) for planning multi-step work. This is the bundled CLI's successor to `TodoWrite`, which it no longer offers.

Nothing else: no shell, no file read/write/edit, no web fetch, no subagents, no skills, no plugins' tools. `state().tools` lists the names above.

## Isolation

Each CLI process is started with:

- `env`: a scrubbed copy of the environment. Every `ANTHROPIC_*` / `CLAUDE*` variable (OAuth tokens, `ANTHROPIC_AUTH_TOKEN`, provider switches, model overrides) and `AWS_BEARER_TOKEN_BEDROCK` are removed, except `ANTHROPIC_BASE_URL`; then `ANTHROPIC_API_KEY` is set explicitly and `CLAUDE_CONFIG_DIR` points to a private directory, `<workDir>/.claude-agent`, so the stored login and settings of any Anthropic CLI you use yourself are invisible. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` turns off telemetry and auto-update traffic.
- `settingSources: []`, `strictMcpConfig: true`, `skills: []`: no user/project settings, hooks, memory files, `apiKeyHelper` or MCP config.
- `tools` (built-ins) limited to the list above, every other built-in in `disallowedTools`, the allowed tools in `allowedTools`, `permissionMode: "dontAsk"` and `permissionPrompts: "none"`: allowed tools run without asking, anything else is denied, nothing ever waits for a permission prompt.
- `systemPrompt`: the studio's prompt as a plain string, which **replaces** the SDK's default coding prompt.
- `verbatimPrompts: true`: prompt text is never treated as slash commands or `@file` mentions.

As a last guard, the session stops if the CLI's `init` message reports any credential source other than `ANTHROPIC_API_KEY`.

## How a session works

One long-lived `query()` in streaming-input mode carries the conversation. Prompts are pushed into its input:

- Follow-up prompts keep the context.
- A prompt sent during a run **steers** it: the CLI hands it to the model inside the running turn, between tool calls.
- `abort()` calls `interrupt()`, which also cancels a running design tool call: the executor's `AbortSignal` fires. `newChat()` ends the CLI process and the next prompt starts a fresh one.
- `setModel()` uses the SDK's `setModel()`; `setThinking()` uses `setMaxThinkingTokens()` and `applyFlagSettings({ effortLevel })`. Both apply to the next model request. If the CLI refuses, the process is restarted with the new options and the conversation is resumed.
- If the CLI process dies, the error is reported and the next prompt resumes the conversation (`resume`) in a new process.

Events: `run_start`/`run_end` (cost from the result's `total_cost_usd`, tokens from its usage), `text_delta`/`thinking_delta` (partial messages), `assistant_end`, `tool_start`/`tool_end`, `error`, `notice` (API retries, compaction, CLI warnings). The transcript is built from the same stream.

**Models** come from the Models API with your key, all marked `vision: true`. If that call fails, the CLI's aliases `sonnet`, `opus` and `haiku` (always the current model of each family) are offered instead. The default is the session's `model` option, else the newest Sonnet.

**Thinking levels**: `auto` (adaptive thinking, the model's default effort), `low` / `medium` / `high` (adaptive thinking at that effort), `off` (thinking disabled). Thinking is streamed as summaries.

## Limitations

- The CLI still adds a few things around the studio's system prompt: a one-line identity ("You are a Claude agent, built on Anthropic's Claude Agent SDK."), an environment note (working directory, platform, OS version), occasional reminders about the task list and the remaining token budget, and, for steering messages, a note that the user wrote during the turn.
- Switching models mid-conversation makes the CLI add a short "model changed" note to the conversation and send a tiny request to the new model.
- Tool-result images are re-encoded by the CLI (e.g. PNG to JPEG) before they reach the model; the chat panel shows that copy. Prompt images must be PNG, JPEG, GIF or WebP; others are skipped with a notice.
- No image generation (`imageGen: false`).
- `effort` has no effect on models without effort support.
- The CLI keeps its session files and copies of tool-result images under `<workDir>/.claude-agent` and copies of prompt images in the system temp directory.
- With some models the CLI lists an internal `DeferredToolPlaceholder` tool; it does nothing.

## Tests

`bun test packages/agent-claude` needs no API key and no network. Besides unit tests for the message mapping, tool names and MCP results, `test/session.e2e.test.ts` runs the real SDK and its bundled binary against a fake Anthropic API on localhost; it is skipped when the native binary is not installed.
