/** npm packages added to a project: the specs `addPackages` accepts and the versions package.json ends up with. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { CodeProjectError } from "./errors.ts";

export const MAX_PACKAGES = 8;

/**
 * A registry package with an optional version or tag: `motion`, `gsap@^3.12`, `@react-three/fiber@latest`. No URLs,
 * git or file specs, aliases or options.
 */
export const PACKAGE_SPEC = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]{0,213}(?:@[\w.^~<>=*+-]{1,50})?$/;

/** `@scope/name@1.2` → `@scope/name`. */
export function packageNameOf(spec: string): string {
	const at = spec.indexOf("@", 1);
	return at === -1 ? spec : spec.slice(0, at);
}

export function checkPackages(packages: readonly string[]): void {
	if (!packages.length) throw new CodeProjectError("invalid", "Name at least one package.");
	if (packages.length > MAX_PACKAGES) throw new CodeProjectError("invalid", `Add at most ${MAX_PACKAGES} packages at a time.`);
	for (const spec of packages) {
		if (!PACKAGE_SPEC.test(spec)) {
			throw new CodeProjectError("invalid", `"${spec}" isn't an npm package name with an optional @version (e.g. "gsap" or "motion@^12").`);
		}
	}
}

const Dependencies = z.record(z.string(), z.string()).optional().catch(undefined);
const PackageJson = z.object({ dependencies: Dependencies, devDependencies: Dependencies });

/** The version ranges package.json has for the packages now (dependencies first, then devDependencies). */
export async function packageVersions(dir: string, packages: readonly string[]): Promise<Record<string, string>> {
	const pkg = PackageJson.safeParse(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")));
	const deps = pkg.data?.dependencies ?? {};
	const devDeps = pkg.data?.devDependencies ?? {};
	const versions: Record<string, string> = {};
	for (const spec of packages) {
		const name = packageNameOf(spec);
		const version = deps[name] ?? devDeps[name];
		if (version !== undefined) versions[name] = version;
	}
	return versions;
}
