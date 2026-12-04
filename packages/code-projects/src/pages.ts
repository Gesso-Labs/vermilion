/** The site's routes, from its App Router `page` files. */
import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import type { PageList } from "@design-studio/workspace";
import { isNotFound } from "./errors.ts";
import { realRoot } from "./paths.ts";

const PAGE_FILE = /^page\.(tsx|ts|jsx|js|mdx)$/;

/**
 * The URL segment a folder adds: null for route groups (`(marketing)`), which add none, and undefined for folders
 * whose pages aren't routes of their own: private folders (`_components`), intercepting routes (`(..)photo`) and
 * parallel-route slots (`@modal`, rendered inside their parent). Dynamic segments keep their brackets.
 */
function segmentOf(folder: string): string | null | undefined {
	if (folder.startsWith("_") || folder.startsWith("(.") || folder.startsWith("@")) return undefined;
	if (folder.startsWith("(") && folder.endsWith(")")) return null;
	return folder;
}

/** Routes from `app/**\/page.*` (or `src/app/`), "/" first, then alphabetical; route handlers aren't pages. */
export async function listPages(dir: string): Promise<PageList> {
	const root = await realRoot(dir);
	let appDir: string | null = null;
	for (const candidate of ["app", "src/app"]) {
		try {
			await readdir(path.join(root, candidate));
			appDir = candidate;
			break;
		} catch (err) {
			if (!isNotFound(err)) throw err;
		}
	}
	if (!appDir) return { pages: [] };

	const pages = new Map<string, string>();
	const pending: { folder: string; route: string[] }[] = [{ folder: appDir, route: [] }];
	while (pending.length) {
		const next = pending.pop();
		if (!next) break;
		let dirents: Dirent[];
		try {
			dirents = await readdir(path.join(root, next.folder), { withFileTypes: true });
		} catch (err) {
			if (isNotFound(err)) continue;
			throw err;
		}
		for (const d of dirents) {
			if (d.isDirectory()) {
				const segment = segmentOf(d.name);
				if (segment !== undefined) {
					pending.push({ folder: `${next.folder}/${d.name}`, route: segment === null ? next.route : [...next.route, segment] });
				}
			} else if (d.isFile() && PAGE_FILE.test(d.name)) {
				const route = `/${next.route.join("/")}`;
				if (!pages.has(route)) pages.set(route, `${next.folder}/${d.name}`);
			}
		}
	}
	const sorted = [...pages].sort(([a], [b]) => (a === "/" ? -1 : b === "/" ? 1 : a < b ? -1 : a > b ? 1 : 0));
	return { pages: sorted.map(([route, file]) => ({ route, file })) };
}
