/**
 * Builds the published package: src/index.ts and its dependencies bundled into one Node script, dist/index.js (what
 * `npx vermilion-mcp` runs), plus the repository's LICENSE next to package.json.
 *
 *   bun run build
 */
import { copyFile, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.join(import.meta.dir, "..");
const outfile = path.join(root, "dist", "index.js");

await rm(path.join(root, "dist"), { recursive: true, force: true });
await Bun.$`${process.execPath} build ${path.join(root, "src", "index.ts")} --target=node --outfile=${outfile}`.quiet();
// The source runs with Bun (its shebang and Bun's `// @bun` marker carry over); the bundle runs with Node.
const code = (await readFile(outfile, "utf8")).replace(/^#!.*\r?\n(\/\/ @bun\r?\n)?/, "");
await writeFile(outfile, `#!/usr/bin/env node\n${code}`);
await copyFile(path.join(root, "..", "..", "LICENSE"), path.join(root, "LICENSE"));
console.log(`Built ${path.relative(process.cwd(), outfile)}`);
