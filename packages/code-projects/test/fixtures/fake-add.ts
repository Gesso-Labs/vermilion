/**
 * A stand-in for `bun add` in tests: `bun fake-add.ts [--dev] <spec…>` records each spec in package.json ("^1.0.0"
 * without a version) and creates node_modules; the package "fail-me" fails like an unknown package.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const dev = args[0] === "--dev";
const specs = dev ? args.slice(1) : args;
if (specs.includes("fail-me")) {
	console.error("error: GET https://registry.npmjs.org/fail-me - 404");
	process.exit(1);
}
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const key = dev ? "devDependencies" : "dependencies";
pkg[key] ??= {};
for (const spec of specs) {
	const at = spec.indexOf("@", 1);
	pkg[key][at === -1 ? spec : spec.slice(0, at)] = at === -1 ? "^1.0.0" : spec.slice(at + 1);
}
await writeFile("package.json", JSON.stringify(pkg, null, 2));
await mkdir("node_modules", { recursive: true });
console.log(`added ${specs.join(" ")}`);
