/**
 * The screen flow of a code project, read from its source (no build, no browser): every page is a screen, and the
 * links between screens are the static targets of `href="/x"` (and `href: "/x"` in nav arrays), `router.push("/x")`,
 * `router.replace("/x")` and `redirect("/x")`. Template targets (`/customers/${id}`) map onto the dynamic route they
 * fit (`/customers/[id]`).
 *
 * A link belongs to every screen that renders the file it's in: the page file, the components it imports
 * (transitively, within the project) and the layouts above it. This is an approximation: a component imported but
 * only rendered conditionally still counts.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ScreenFlow } from "@design-studio/workspace";
import { z } from "zod";
import { listFiles } from "./files.ts";
import { listPages } from "./pages.ts";
import { realRoot } from "./paths.ts";

const CODE_FILE = /\.(tsx|ts|jsx|js|mjs|mts)$/;
const RESOLVE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".mts"];
/** Files that wrap every page below their folder. */
const WRAPPER_FILE = /^(layout|template)\.(tsx|ts|jsx|js)$/;
/** Generated or vendored code isn't the app's own source. */
const SKIPPED = /(^|\/)(next-env\.d\.ts|.*\.d\.ts)$/;

type Link = ScreenFlow["links"][number];

/**
 * Blanks out comments (keeping line breaks, so positions stay valid) so commented-out links don't count. Strings and
 * template literals are skipped over; regular expression literals aren't recognized (rarely an issue in page code).
 */
export function blankComments(source: string): string {
	const out = source.split("");
	let i = 0;
	const blank = (from: number, to: number) => {
		for (let j = from; j < to; j++) if (out[j] !== "\n" && out[j] !== "\r") out[j] = " ";
	};
	while (i < source.length) {
		const c = source[i];
		const next = source[i + 1];
		if (c === "/" && next === "/") {
			const end = source.indexOf("\n", i);
			const stop = end === -1 ? source.length : end;
			blank(i, stop);
			i = stop;
		} else if (c === "/" && next === "*") {
			const end = source.indexOf("*/", i + 2);
			const stop = end === -1 ? source.length : end + 2;
			blank(i, stop);
			i = stop;
		} else if (c === '"' || c === "'" || c === "`") {
			i++;
			while (i < source.length && source[i] !== c) {
				if (source[i] === "\\") i++;
				else if (c !== "`" && source[i] === "\n") break;
				i++;
			}
			i++;
		} else i++;
	}
	return out.join("");
}

/** Index of the character closing the bracket/brace opened at `open`, skipping strings; -1 when unbalanced. */
function matching(source: string, open: number): number {
	const pairs: Record<string, string> = { "{": "}", "(": ")", "[": "]" };
	const stack: string[] = [];
	for (let i = open; i < source.length; i++) {
		const c = source[i] ?? "";
		if (c === '"' || c === "'" || c === "`") {
			i++;
			while (i < source.length && source[i] !== c) {
				if (source[i] === "\\") i++;
				i++;
			}
			continue;
		}
		const close = pairs[c];
		if (close) stack.push(close);
		else if (c === stack.at(-1)) {
			stack.pop();
			if (!stack.length) return i;
		}
	}
	return -1;
}

/** A link target as written: a plain string, or a template literal whose `${…}` parts are marked with "\u0000". */
const DYNAMIC = "\u0000";

/** The target expression starting at `at`: `"…"`, `'…'`, `` `…` `` (static parts kept), or null for anything else. */
function readTarget(source: string, at: number): { target: string; end: number } | null {
	const quote = source[at];
	if (quote === '"' || quote === "'") {
		const end = source.indexOf(quote, at + 1);
		if (end === -1) return null;
		const target = source.slice(at + 1, end);
		return target.includes("\n") ? null : { target, end: end + 1 };
	}
	if (quote !== "`") return null;
	let target = "";
	let i = at + 1;
	while (i < source.length && source[i] !== "`") {
		if (source[i] === "$" && source[i + 1] === "{") {
			const close = matching(source, i + 1);
			if (close === -1) return null;
			target += DYNAMIC;
			i = close + 1;
		} else {
			if (source[i] === "\\") i++;
			target += source[i] ?? "";
			i++;
		}
	}
	return { target, end: i + 1 };
}

/** Static visible text of a JSX element's children: tags and `{…}` expressions dropped (`{" "}` kept as a space). */
function staticText(inner: string): string | null {
	let text = "";
	let i = 0;
	while (i < inner.length) {
		const c = inner[i];
		if (c === "{") {
			const close = matching(inner, i);
			if (close === -1) return null;
			const expression = inner.slice(i + 1, close).trim();
			if (/^(["'])[^"'\n]*\1$/.test(expression)) text += expression.slice(1, -1);
			i = close + 1;
		} else if (c === "<") {
			const close = inner.indexOf(">", i);
			if (close === -1) return null;
			i = close + 1;
		} else {
			text += c;
			i++;
		}
	}
	const label = text
		.replace(/&amp;/g, "&")
		.replace(/&nbsp;/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	return label || null;
}

/** The label of the JSX element whose opening tag contains `attrAt`: its static text, else its aria-label. */
function jsxLabel(source: string, attrAt: number): string | null {
	const tagStart = source.lastIndexOf("<", attrAt);
	const name = /^<([A-Za-z][\w.]*)/.exec(source.slice(tagStart, tagStart + 80))?.[1];
	if (tagStart === -1 || !name) return null;
	// The end of the opening tag: the first ">" outside attribute expressions.
	let end = -1;
	for (let i = tagStart + 1; i < source.length; i++) {
		const c = source[i];
		if (c === "{") {
			const close = matching(source, i);
			if (close === -1) return null;
			i = close;
		} else if (c === '"' || c === "'") {
			const close = source.indexOf(c, i + 1);
			if (close === -1) return null;
			i = close;
		} else if (c === ">") {
			end = i;
			break;
		}
	}
	if (end === -1) return null;
	const opening = source.slice(tagStart, end);
	const aria = /\baria-label=(["'])([^"']*)\1/.exec(opening)?.[2]?.trim() || null;
	if (source[end - 1] === "/") return aria;
	const close = source.indexOf(`</${name}>`, end);
	if (close === -1) return aria;
	return staticText(source.slice(end + 1, close)) ?? aria;
}

/** The `label`/`title`/`name` string property next to an `href:` property in the same object literal. */
function objectLabel(source: string, propAt: number): string | null {
	const start = source.lastIndexOf("{", propAt);
	if (start === -1) return null;
	const end = matching(source, start);
	const object = source.slice(start, end === -1 ? propAt + 200 : end);
	return /\b(?:label|title|name)\s*:\s*(["'])([^"'\n]+)\1/.exec(object)?.[2] ?? null;
}

interface RawLink {
	target: string;
	label: string | null;
	line: number;
}

const LINK_PATTERNS: { pattern: RegExp; label: "jsx" | "object" | "none" }[] = [
	// `href="/x"`, or `href={…}` with targets anywhere in the expression (`cond ? "/a" : "/b"`, `` `/c/${id}` ``).
	{ pattern: /\bhref\s*=\s*(?=["'{])/g, label: "jsx" },
	{ pattern: /\bhref\s*:\s*(?=["'`])/g, label: "object" },
	{ pattern: /\brouter\s*\.\s*(?:push|replace)\s*(?=\()/g, label: "none" },
	{ pattern: /\b(?:redirect|permanentRedirect)\s*(?=\()/g, label: "none" },
];

/** The string and template literals between `from` and `to`, outside nested template parts. */
function literalsIn(source: string, from: number, to: number): string[] {
	const found: string[] = [];
	for (let i = from; i < to; i++) {
		const c = source[i];
		if (c !== '"' && c !== "'" && c !== "`") continue;
		const read = readTarget(source, i);
		if (!read) break;
		found.push(read.target);
		i = read.end - 1;
	}
	return found;
}

/** Every link with a target starting with "/" in a (comment-free) source file. */
export function findLinks(source: string): RawLink[] {
	const lineStarts = [0];
	for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStarts.push(i + 1);
	const lineOf = (index: number) => {
		let lo = 0;
		let hi = lineStarts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if ((lineStarts[mid] ?? 0) <= index) lo = mid;
			else hi = mid - 1;
		}
		return lo + 1;
	};
	const links: RawLink[] = [];
	for (const { pattern, label } of LINK_PATTERNS) {
		for (const match of source.matchAll(pattern)) {
			const at = match.index + match[0].length;
			let targets: string[];
			if (source[at] === "{" || source[at] === "(") {
				const close = matching(source, at);
				targets = close === -1 ? [] : literalsIn(source, at + 1, close);
			} else {
				const read = readTarget(source, at);
				targets = read ? [read.target] : [];
			}
			const local = targets.filter((t) => t.startsWith("/") && !t.startsWith("//"));
			if (!local.length) continue;
			const text = label === "jsx" ? jsxLabel(source, match.index) : label === "object" ? objectLabel(source, match.index) : null;
			for (const target of local) links.push({ target, label: text, line: lineOf(match.index) });
		}
	}
	return links.sort((a, b) => a.line - b.line);
}

/** Path segments of a target: query and hash dropped. Segments containing a `${…}` part are dynamic. */
function targetSegments(target: string): string[] {
	const end = target.search(/[?#]/);
	const pathname = end === -1 ? target : target.slice(0, end);
	return pathname.split("/").filter(Boolean);
}

/** How well a route fits a target's segments: its number of static segments, or null when it doesn't fit. */
function fit(route: string, segments: string[]): number | null {
	const parts = route.split("/").filter(Boolean);
	let score = 0;
	for (const [i, part] of parts.entries()) {
		const segment = segments[i];
		// Optional catch-all: the rest, even nothing. Catch-all: the rest, at least one segment.
		if (part.startsWith("[[...")) return score;
		if (part.startsWith("[...")) return segment === undefined ? null : score;
		if (segment === undefined) return null;
		if (part.startsWith("[")) continue;
		if (segment !== part) return null;
		score++;
	}
	return parts.length === segments.length ? score : null;
}

/**
 * The route a target leads to: the fitting page route with the most static segments, or the target's own path when
 * it's static, isn't a file (`/logo.svg`) and no page fits (a broken link still shows). Null for dynamic targets
 * that fit no route.
 */
export function routeFor(target: string, routes: string[]): string | null {
	const segments = targetSegments(target);
	let best: { route: string; score: number } | null = null;
	for (const route of routes) {
		const score = fit(route, segments);
		if (score !== null && (!best || score > best.score)) best = { route, score };
	}
	if (best) return best.route;
	if (segments.some((s) => s.includes(DYNAMIC)) || /\.[a-z0-9]+$/i.test(segments.at(-1) ?? "")) return null;
	return `/${segments.join("/")}`;
}

/** The part of tsconfig.json that maps import aliases. */
const TsConfig = z.object({
	compilerOptions: z.object({ paths: z.record(z.string(), z.array(z.string())).optional() }).optional(),
});

/** Reads tsconfig `paths` like `"@/*": ["./*"]`; falls back to `@/*` → the project root (or `src/`). */
async function aliases(root: string, srcLayout: boolean): Promise<[string, string][]> {
	const fallback: [string, string][] = [["@/", srcLayout ? "src/" : ""]];
	let paths: Record<string, string[]> | undefined;
	try {
		const text = await readFile(path.join(root, "tsconfig.json"), "utf8");
		// tsconfig allows comments and trailing commas.
		const parsed = TsConfig.safeParse(JSON.parse(blankComments(text).replace(/,(\s*[}\]])/g, "$1")));
		paths = parsed.success ? parsed.data.compilerOptions?.paths : undefined;
	} catch {
		return fallback;
	}
	const found: [string, string][] = [];
	for (const [key, [first] = []] of Object.entries(paths ?? {})) {
		if (!key.endsWith("*") || !first?.endsWith("*")) continue;
		found.push([
			key.slice(0, -1),
			path.posix
				.normalize(first.slice(0, -1))
				.replace(/^\.\/?$/, "")
				.replace(/^\.\//, ""),
		]);
	}
	return found.length ? found : fallback;
}

const IMPORT = /\b(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"'\n]+)["']|\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g;

/** The project files a file imports (type-only imports included: harmless for reachability). */
function importsOf(file: string, source: string, files: Set<string>, alias: [string, string][]): string[] {
	const found: string[] = [];
	for (const match of source.matchAll(IMPORT)) {
		const spec = match[1] ?? match[2];
		if (!spec) continue;
		let base: string | null = null;
		if (spec.startsWith("./") || spec.startsWith("../")) base = path.posix.join(path.posix.dirname(file), spec);
		else {
			for (const [prefix, target] of alias) {
				if (spec.startsWith(prefix)) {
					base = path.posix.join(target || ".", spec.slice(prefix.length));
					break;
				}
			}
		}
		if (base === null) continue;
		const candidates = [base, ...RESOLVE_EXTENSIONS.map((e) => base + e), ...RESOLVE_EXTENSIONS.map((e) => `${base}/index${e}`)];
		const hit = candidates.find((c) => files.has(c));
		if (hit) found.push(hit);
	}
	return found;
}

/** Static title of a page: `metadata.title` when it's a string, else the text of its first `<h1>` when static. */
function pageTitle(source: string): string | null {
	const metadata = /export\s+const\s+metadata\b[^=]*=\s*\{/.exec(source);
	if (metadata) {
		const open = metadata.index + metadata[0].length - 1;
		const object = source.slice(open, matching(source, open) + 1);
		const title = /(?:^|[{,\s])title\s*:\s*(["'`])([^"'`\n$]+)\1/.exec(object)?.[2]?.trim();
		if (title) return title;
	}
	const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(source);
	if (!h1?.[1]) return null;
	const inner = h1[1];
	// Only plain text counts: `{customer.name}` is data, not a title.
	if (/\{(?!\s*["'][^"']*["']\s*\})/.test(inner)) return null;
	return staticText(inner);
}

/** Screens and links of the project in `dir` (see the module comment). */
export async function listFlow(dir: string): Promise<ScreenFlow> {
	const [{ pages }, { files: listed }, root] = await Promise.all([listPages(dir), listFiles(dir), realRoot(dir)]);
	const codeFiles = listed
		.filter((f) => f.text && CODE_FILE.test(f.path) && !SKIPPED.test(f.path))
		.map((f) => f.path)
		.sort();
	const fileSet = new Set(codeFiles);
	const sources = new Map<string, string>();
	await Promise.all(
		codeFiles.map(async (file) => {
			try {
				sources.set(file, blankComments(await readFile(path.join(root, ...file.split("/")), "utf8")));
			} catch {
				// Deleted since the listing: it renders nothing.
			}
		}),
	);
	const srcLayout = pages.some((p) => p.file.startsWith("src/app/"));
	const alias = await aliases(root, srcLayout);
	const imports = new Map<string, string[]>();
	for (const [file, source] of sources) imports.set(file, importsOf(file, source, fileSet, alias));

	// Layouts and templates by folder, to wrap every page below them.
	const wrappers = new Map<string, string[]>();
	for (const file of sources.keys()) {
		if (!WRAPPER_FILE.test(path.posix.basename(file))) continue;
		const folder = path.posix.dirname(file);
		wrappers.set(folder, [...(wrappers.get(folder) ?? []), file]);
	}

	// Which routes render each file.
	const routesOf = new Map<string, Set<string>>();
	for (const page of pages) {
		const start = [page.file];
		const appRoot = srcLayout ? "src/app" : "app";
		for (let folder = path.posix.dirname(page.file); ; folder = path.posix.dirname(folder)) {
			start.push(...(wrappers.get(folder) ?? []));
			if (folder === appRoot || folder === "." || !folder.includes("/")) break;
		}
		const seen = new Set<string>();
		const pending = [...start];
		while (pending.length) {
			const file = pending.pop();
			if (file === undefined || seen.has(file)) continue;
			seen.add(file);
			pending.push(...(imports.get(file) ?? []));
		}
		for (const file of seen) {
			const routes = routesOf.get(file) ?? new Set<string>();
			routes.add(page.route);
			routesOf.set(file, routes);
		}
	}

	const routes = pages.map((p) => p.route);
	const order = new Map(routes.map((r, i) => [r, i]));
	const pageFile = new Map(pages.map((p) => [p.route, p.file]));
	/** Which of two links between the same screens to show: labeled ones first, then the screen's own page file's. */
	const weight = (route: string, file: string, label: string | null) => (label === null ? 2 : 0) + (pageFile.get(route) === file ? 0 : 1);
	const links = new Map<string, { link: Link; weight: number }>();
	// Files in path order and links in line order: the same source always gives the same flow.
	for (const file of codeFiles) {
		const source = sources.get(file);
		const from = routesOf.get(file);
		if (source === undefined || !from) continue;
		for (const raw of findLinks(source)) {
			const to = routeFor(raw.target, routes);
			if (!to) continue;
			for (const route of from) {
				if (route === to) continue;
				const key = `${route}\u0000${to}`;
				const w = weight(route, file, raw.label);
				const existing = links.get(key);
				if (!existing || w < existing.weight) {
					links.set(key, { link: { from: route, to, label: raw.label, at: `${file}:${raw.line}` }, weight: w });
				}
			}
		}
	}

	const rank = (route: string) => order.get(route) ?? routes.length;
	const sorted = [...links.values()]
		.map((l) => l.link)
		.sort((a, b) => rank(a.from) - rank(b.from) || rank(a.to) - rank(b.to) || (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
	return {
		screens: pages.map((p) => ({ route: p.route, file: p.file, title: pageTitle(sources.get(p.file) ?? "") })),
		links: sorted,
	};
}
