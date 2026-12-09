# packages/code-projects: websites and web apps as real code

`@design-studio/code-projects` is the server-side library behind code projects: websites and web apps. A code project is a real Next.js (App Router) + Tailwind CSS v4 + TypeScript project in its workspace folder. `apps/server` uses this package for the `/api` code-project routes, and the agent's code tools use it too. The HTTP contract and schemas live in `@design-studio/workspace`.

```ts
const code = createCodeProjects(); // options: portRange, installCommand, devCommand, addCommand
await code.scaffold(dir, "landing", "My site");
await code.listFiles(dir); // FileList
await code.readFile(dir, "app/page.tsx"); // FileContent (text, ≤ MAX_TEXT_FILE_BYTES)
await code.writeFile(dir, { path, content, baseUpdatedAt }); // ConflictError on a stale base
await code.listPages(dir); // PageList
await code.listFlow(dir); // ScreenFlow: screens and the links between them
await code.saveMedia(dir, "Hero.webp", bytes, "image/webp"); // MediaFile in public/images/
await code.listMedia(dir); // MediaFile[]: every image and video under public/
await code.addPackages(dir, ["motion"]); // { motion: "^12.23.0" }
await code.dev.ensure(dir); // the running dev server's URL
```

## Files

- Paths are POSIX-style and relative to the project. Absolute paths, drive letters, `..`, NTFS streams, trailing dots and device names are refused with `CodePathError`. So is anything whose nearest existing ancestor resolves outside the project once symlinks are followed.
- `.git/` and `.vermilion/` can't be read or written. `node_modules/` and `.next/` can be read but not written. The workspace store's `project.json` and `thumbnail.png` at the root aren't part of the site's code.
- Listings skip `node_modules`, `.next`, `.git`, `.vermilion` (at any depth) and symlinks, and stop at 5000 files. A file counts as text when its extension says so, or else when its first bytes contain no NUL and decode as UTF-8.
- `updatedAt` is the file's modification time in milliseconds. A non-null `baseUpdatedAt` must match it, and every write moves it strictly forward. Writes to one file run one at a time.

## Media

Images and videos live in `public/images/` and `public/videos/`, so the site serves them at `/images/<name>` and `/videos/<name>`.

- `saveMedia` takes the types in `IMAGE_TYPES` and `VIDEO_TYPES` only, and the file's first bytes must show that type. Images are capped at `MAX_IMAGE_BYTES`, videos at `MAX_VIDEO_BYTES`.
- The name loses its folders and extension, becomes lowercase ASCII letters, digits and dashes (at most 60 characters), and gets the type's extension (`Hero Shot.JPEG` → `hero-shot.jpg`). A taken name gets `-2`, `-3`…; files are created exclusively, so concurrent saves never overwrite each other.
- `listMedia` finds every image and video under `public/` by extension. The width and height of PNG, JPEG, WebP, GIF and AVIF files come from their headers; SVGs and videos have none.
- `rawFile` returns any readable project file up to `MAX_VIDEO_BYTES` with its Content-Type, for the server's `raw` route.
- Writes passed an author (`agent` or `user`) are reported as theirs by the file watcher, like `writeFile`.
- `saveAttachments` saves the images of a prompt as `.vermilion/attachments/<n>.<ext>`, numbered on from the highest number there and typed by their content; other files are skipped. `readAttachment` reads one back by that path only.

## Packages

`addPackages(dir, packages, { dev })` adds at most 8 registry packages, each a name with an optional version or tag (`PACKAGE_SPEC`: `gsap`, `motion@^12`, `@react-three/fiber@latest`). URLs, git and file specs and options are refused.

- It runs `bun add [--dev] <packages>`. Bun runs no lifecycle scripts of dependencies it doesn't trust.
- While it runs, the dev server is stopped and its state is `installing`, with the output in its log. Afterwards the server starts again if it was running or starting, or if a start was asked for meanwhile.
- The new `package.json` is recorded as installed, so the next start doesn't install again.
- It resolves with the version ranges `package.json` now has for the packages, and rejects with the last error line when `bun add` fails.

## Pages

Routes come from `app/**/page.{tsx,ts,jsx,js,mdx}` (or `src/app/`):

- Route groups `(marketing)` are stripped.
- Dynamic segments keep their brackets (`/blog/[slug]`).
- Private folders (`_x`), parallel-route slots (`@x`) and intercepting routes (`(.)x`) are skipped.
- Route handlers aren't pages.

## Templates

Templates live in `templates/<template>/` and are copied verbatim, so they're excluded from Biome. In code and JSON files, `{{name}}` becomes the project name escaped for a double-quoted string. In other files it is inserted unchanged. `{{packageName}}` becomes an npm-safe slug of the name.

- **landing**: a neutral landing page made of the hero, features, testimonial, pricing, FAQ, call-to-action and footer sections in `components/`. It also has `app/pricing/page.tsx`, and the site's copy lives in `lib/site.ts`. It uses no external images or fonts.
- **blank**: one minimal page.
- **dashboard** (web app): a sidebar app shell with an overview (KPI cards, an SVG revenue chart, recent activity), a searchable and sortable customer table with pagination, customer detail with tabs, orders filtered by status, and settings saved to localStorage.
- **crm** (web app): a pipeline board (native drag and drop, or ← / → on a card's handle), deal detail with an activity timeline and notes, contacts with filters, contact detail, and settings.

The web app templates keep their seed data in `lib/data/*.json` behind typed accessors in `lib/data.ts`, and what the user changes in a small typed store (`lib/store.ts`) persisted to localStorage. They have loading, error and not-found states.

## Screen flow

`listFlow` reads the source, without building or rendering:

- Every page is a screen. Its title is the page's `metadata.title` when that's a string, else the static text of its first `<h1>`.
- Links come from static targets of `href="/x"` and `href={…}` expressions, `href: "/x"` in object literals (nav arrays, labeled by their `label`, `title` or `name`), `router.push`/`router.replace`, and `redirect`/`permanentRedirect`. The query and hash are dropped.
- Template targets like `` `/customers/${id}` `` map to the dynamic route they fit (`/customers/[id]`) and are dropped when none fits. A static target without a page is kept, so a broken link still shows. File targets (`/logo.svg`) are dropped.
- A link belongs to every screen that renders its file: the page file, the project files it imports (transitively, through relative imports and tsconfig `paths` aliases) and the layouts and templates above it. Links in comments don't count, and a screen's links to itself are left out.
- Links between the same two screens are deduped. A labeled link wins over an unlabeled one, then one in the screen's own page file.

## Dev servers

Each project gets at most one dev server, on a port from 4500–4599, bound to 127.0.0.1.

- Before starting, `start` runs `bun install` if `node_modules` is missing or `package.json` changed since the last install. It keeps a hash in `.vermilion/dev.json` to tell.
- It then spawns `bun x next dev -p <port> -H 127.0.0.1` and resolves once the server answers HTTP on `/`.
- Commands are argument arrays, never shell strings.
- The log keeps the last 200 lines.
- A server that exits on its own becomes `failed`, with its last error line.
- `stop` kills the whole process tree: `taskkill /T /F` on Windows, the process group elsewhere.
- `stopAll` runs on server shutdown. Children are also killed when the server process exits.
