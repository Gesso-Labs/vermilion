# packages/code-projects: websites as real code

`@design-studio/code-projects` is the server-side library behind website projects. A website project is a real Next.js (App Router) + Tailwind CSS v4 + TypeScript project in its workspace folder. `apps/server` uses this package for the `/api` code-project routes, and the agent's code tools use it too. The HTTP contract and schemas live in `@design-studio/workspace`.

```ts
const code = createCodeProjects(); // options: portRange, installCommand, devCommand
await code.scaffold(dir, "landing", "My site");
await code.listFiles(dir); // FileList
await code.readFile(dir, "app/page.tsx"); // FileContent (text, ≤ MAX_TEXT_FILE_BYTES)
await code.writeFile(dir, { path, content, baseUpdatedAt }); // ConflictError on a stale base
await code.listPages(dir); // PageList
await code.dev.ensure(dir); // the running dev server's URL
```

## Files

- Paths are POSIX-style and relative to the project. Absolute paths, drive letters, `..`, NTFS streams, trailing dots and device names are refused with `CodePathError`. So is anything whose nearest existing ancestor resolves outside the project once symlinks are followed.
- `.git/` and `.vermilion/` can't be read or written. `node_modules/` and `.next/` can be read but not written. The workspace store's `project.json` and `thumbnail.png` at the root aren't part of the site's code.
- Listings skip `node_modules`, `.next`, `.git`, `.vermilion` (at any depth) and symlinks, and stop at 5000 files. A file counts as text when its extension says so, or else when its first bytes contain no NUL and decode as UTF-8.
- `updatedAt` is the file's modification time in milliseconds. A non-null `baseUpdatedAt` must match it, and every write moves it strictly forward. Writes to one file run one at a time.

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

## Dev servers

Each project gets at most one dev server, on a port from 4500–4599, bound to 127.0.0.1.

- Before starting, `start` runs `bun install` if `node_modules` is missing or `package.json` changed since the last install. It keeps a hash in `.vermilion/dev.json` to tell.
- It then spawns `bun x next dev -p <port> -H 127.0.0.1` and resolves once the server answers HTTP on `/`.
- Commands are argument arrays, never shell strings.
- The log keeps the last 200 lines.
- A server that exits on its own becomes `failed`, with its last error line.
- `stop` kills the whole process tree: `taskkill /T /F` on Windows, the process group elsewhere.
- `stopAll` runs on server shutdown. Children are also killed when the server process exits.
