# Scripts

Maintenance scripts for the repository. Run them from the repository root with Bun.

| Script           | Root command          | What it does                                                                                                                                              |
| ---------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `screenshots.ts` | `bun run screenshots` | Regenerates `docs/screenshots/<name>.png` from `examples/designs/<name>.studio.json` by opening each design in a running Vermilion and exporting a 1× PNG |

## screenshots.ts

```bash
bun run dev                                              # in another terminal; note Vermilion's URL
bun scripts/screenshots.ts --url http://localhost:3001   # all designs
bun scripts/screenshots.ts --url http://localhost:3001 05-salomon-xt6
```

Options: `--url <url>` (default `http://localhost:3000`), `--out <dir>` (default `docs/screenshots`), and optional design names. It needs Playwright's Chromium (`bunx playwright install chromium`) and network access for Google Fonts. `docs/screenshots/studio.png` is taken by hand.

Commit regenerated images only when the design changed: re-rendering an unchanged design gives slightly different pixels (grain, anti-aliasing).
