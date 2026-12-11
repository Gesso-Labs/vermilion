# packages/renderer: headless rendering

`@design-studio/renderer` renders web pages on the server with one shared headless Chromium (Playwright). The local server uses it for the agent's `site_screenshot` tool and for website project thumbnails.

```ts
import { createRenderer } from "@design-studio/renderer";

const renderer = createRenderer();
const { png, status, consoleErrors } = await renderer.screenshot("http://localhost:4500/", { width: 1440, fullPage: false });
await renderer.close();
```

- The browser starts on the first screenshot and is shared by every later one; each screenshot gets its own browser context.
- `screenshot` waits for the page's `load` event and then (up to 10 s) for the network to go idle, and reports the main document's HTTP status and the console errors and uncaught exceptions seen while loading.
- It uses the Chromium that Playwright installs. If it's missing, screenshots fail with a message asking to run `bunx playwright install chromium`.

## Planned

Render designs without an open Vermilion tab: canvas thumbnails, gallery and README images, visual regression checks in CI, server-side exports and batch rendering for ads (batch fill, auto-resize), with the same base CSS and embedded Google Fonts Vermilion uses (`packages/editor-engine/src/io/files.ts`), so output matches the studio's own export pixel for pixel. See [docs/ROADMAP.md](../../docs/ROADMAP.md) and [CONTRIBUTING.md](../../CONTRIBUTING.md).
