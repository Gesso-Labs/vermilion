# Contributing to Vermilion

Thanks for helping! Vermilion is an open-source studio to design and build with the AI agent you already use. Bug fixes, new features, agent adapters, kits, exporters, docs and design examples are all welcome.

## How contributions flow

| Branch      | What it is                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `main`      | Production. Only updated by the maintainer, by merging `dev` when it's ready to release. Never open pull requests against `main`. |
| `dev`       | Where all work comes together. Every pull request targets `dev`.                                                                  |
| your branch | One branch per change, created from the latest `dev`.                                                                             |

1. **Fork** the repository on GitHub (maintainers with write access can skip this and push branches directly).
2. **Branch from `dev`**, named after the change: `feat/stroke-dash-controls`, `fix/text-wrap-on-resize`, `docs/kit-guide`.

   ```bash
   git clone https://github.com/<you>/studio.git
   cd studio
   git remote add upstream https://github.com/Gesso-Labs/vermilion.git
   git fetch upstream
   git switch -c feat/my-change upstream/dev
   ```

3. **Make your change** and run the checks below.
4. **Stay current:** if `dev` moved on while you worked, rebase onto it (`git fetch upstream && git rebase upstream/dev`) and fix any conflicts.
5. **Open a pull request into `dev`** (on GitHub, set the base branch to `dev`, not `main`) and fill in the template.
6. **Review:** the maintainer reviews it; CI must be green. Push follow-up commits to the same branch to address feedback. Once approved, the maintainer merges it into `dev`.
7. **Release:** `dev` is merged into `main` (production) by the maintainer.

## Getting set up

Requirements:

- [Bun](https://bun.sh) 1.4 or newer
- For the agent: [omp](https://github.com/can1357/oh-my-pi) installed globally (`bun install -g @oh-my-pi/pi-coding-agent`) and logged in to at least one model provider. The studio itself works without it.

```bash
bun install
bun run dev        # studio on http://localhost:3000, local server on http://localhost:4317 (agent: /ws)
```

## Repository layout

```
apps/web               Next.js studio app
apps/server            Local server: projects on disk (HTTP API) and the bridge to the selected agent adapter
packages/editor-engine Browser editor engine (canvas, panels, file I/O, in-browser agent tools)
packages/protocol      Versioned studio ↔ server message schemas
packages/document      Project file format, versioning and migrations
packages/workspace     Workspaces and projects on disk: HTTP API contract and the server's folder store
packages/design-tools  Design tools + system prompt shared by every agent
packages/agent-core    Agent adapter interface
packages/agent-omp     omp adapter
packages/agent-claude  Claude Agent adapter (your own Anthropic API key)
packages/config        Shared tsconfig presets
examples/designs       Editable showcase designs
tests/e2e              Browser tests (Playwright)
scripts                Maintenance scripts (showcase screenshots)
docs/                  Roadmap, architecture and showcase screenshots
```

Folders with only a `README.md` (`apps/docs`, `packages/mcp-server`, `packages/code-projects`, `packages/renderer`, `packages/exporters`, `packages/importers`, `packages/ui`, `kits/`) are planned work: each README describes the intended design and how to start.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together and [docs/ROADMAP.md](docs/ROADMAP.md) for where the project is going.

## Before you open a pull request

Run the same checks as CI:

```bash
bun run typecheck   # every workspace
bun run lint        # Biome lint + format check (bun run format fixes formatting)
bun test            # unit tests
bun run build       # production build of the studio
bun run test:e2e    # browser tests (first time: cd tests/e2e && bunx playwright install chromium)
```

Guidelines:

- **Keep pull requests focused.** One change per PR; open an issue first for larger features so we can agree on the approach.
- **TypeScript, strict.** No `any`, no `@ts-ignore`. Validate untrusted input (network messages, files, agent tool arguments) with the schemas in `packages/protocol` and `packages/document`.
- **Tests for behaviour.** Add tests for parsing, migrations, geometry and other logic that can break in ways users would notice. Put them in the package's `test/` folder.
- **Protocol changes.** Any breaking change to `packages/protocol` must bump `PROTOCOL_VERSION`.
- **File format changes.** Changes to the project file format bump `PROJECT_VERSION` in `packages/document` and add a migration from the previous version, with a test.
- **Commits.** Write clear, imperative commit messages ("Add stroke dash controls"). Update `CHANGELOG.md` under _Unreleased_ for user-visible changes.
- **UI changes.** Include a screenshot or short recording in the PR.

## Reporting bugs and requesting features

Use the issue templates. For bugs, include steps to reproduce, what you expected and what happened, plus your browser and OS. For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Code of conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). By participating you agree to uphold it.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
