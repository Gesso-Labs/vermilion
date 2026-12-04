/** A stand-in for `bun install` in tests: creates node_modules, or fails when package.json asks it to. */
import { mkdir, readFile } from "node:fs/promises";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
if (pkg.failInstall) {
	console.error("error: no version matching ^99.0.0 for next");
	process.exit(1);
}
await mkdir("node_modules", { recursive: true });
console.log("installed");
