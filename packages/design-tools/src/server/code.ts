/**
 * Runs the code tools (../code-tools.ts) on a code project's folder (website or web app) through
 * `@design-studio/code-projects`, which keeps every path inside the project, and renders pages with
 * `@design-studio/renderer`. The only process started here is the project's own TypeScript compiler (site_check), with
 * a fixed command line and a timeout; code_add_package has code-projects run the package manager.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CodeProjectError, type CodeProjects, packageNameOf } from "@design-studio/code-projects";
import type { ToolOutput } from "@design-studio/protocol";
import type { Renderer } from "@design-studio/renderer";
import type { FileList, MediaFile, Project } from "@design-studio/workspace";
import sharp from "sharp";
import { z } from "zod";
import { CODE_TOOL_INPUTS, type CodeToolName, READ_LIMIT, SCREENSHOT_WIDTHS } from "../code-tools.ts";
import { SKILL_CATEGORIES } from "../skill-meta.ts";
import { loadMedia } from "./images.ts";
import { matchesSkill, type Skill, type SkillLibrary, type SkillMeta } from "./skills.ts";

/** A project open in the studio, with its folder on disk. */
export interface OpenProject {
	project: Project;
	dir: string;
}

export interface CodeToolContext {
	open: OpenProject;
	code: CodeProjects;
	renderer: Renderer;
	/** The skill library the skill_* tools read. */
	skills: SkillLibrary;
	/** A tool changed the project's files. */
	changed(): void;
	signal: AbortSignal | undefined;
}

export const NO_WEBSITE = "Open a website or web app project to use code tools.";
const TSC_TIMEOUT_MS = 60_000;
const ROUTE_TIMEOUT_MS = 60_000;
const MAX_IMAGE_SIDE = 1600;
const MAX_LINE_CHARS = 2000;
const MAX_TSC_LINES = 60;
const MAX_LOG_ERRORS = 20;

type Run = (rawArgs: unknown, ctx: CodeToolContext) => Promise<ToolOutput>;

export function issues(error: z.ZodError): string {
	return error.issues.map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`).join("; ");
}

function handler<S extends z.ZodObject>(
	name: CodeToolName,
	schema: S,
	run: (args: z.output<S>, ctx: CodeToolContext) => Promise<ToolOutput>,
): Run {
	return (rawArgs, ctx) => {
		const parsed = schema.safeParse(rawArgs ?? {});
		if (!parsed.success) throw new Error(`Invalid arguments for ${name}: ${issues(parsed.error)}`);
		return run(parsed.data, ctx);
	};
}

// ---------- Files ----------

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The files as an indented tree: folders end with `/`, files show their size. */
export function fileTree(files: FileList["files"]): string {
	if (!files.length) return "The project has no files.";
	const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	const lines = [`${files.length} file${files.length === 1 ? "" : "s"}:`];
	let open: string[] = [];
	for (const file of sorted) {
		const parts = file.path.split("/");
		const dirs = parts.slice(0, -1);
		let same = 0;
		while (same < dirs.length && same < open.length && dirs[same] === open[same]) same++;
		for (let d = same; d < dirs.length; d++) lines.push(`${"  ".repeat(d)}${dirs[d]}/`);
		open = dirs;
		lines.push(`${"  ".repeat(dirs.length)}${parts.at(-1)} (${formatSize(file.size)}${file.text ? "" : ", binary"})`);
	}
	return lines.join("\n");
}

const splitLines = (content: string): string[] => {
	const lines = content.split("\n").map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
	if (lines.at(-1) === "") lines.pop();
	return lines;
};

function numbered(lines: string[], first: number, width: number): string {
	return lines
		.map((line, i) => {
			const text = line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}… [line truncated]` : line;
			return `${String(first + i).padStart(width)}\t${text}`;
		})
		.join("\n");
}

function readWindow(path: string, content: string, offset = 1, limit = READ_LIMIT): string {
	const lines = splitLines(content);
	if (!lines.length) return `${path} is empty.`;
	if (offset > lines.length)
		throw new Error(`${path} has only ${lines.length} line${lines.length === 1 ? "" : "s"}; offset ${offset} is past its end.`);
	const last = Math.min(lines.length, offset + limit - 1);
	const width = String(last).length;
	const header = `${path}: lines ${offset}–${last} of ${lines.length}`;
	const more = last < lines.length ? `\n… ${lines.length - last} more lines: read on with offset ${last + 1}.` : "";
	return `${header}\n${numbered(lines.slice(offset - 1, last), offset, width)}${more}`;
}

function countOccurrences(haystack: string, needle: string): number {
	let count = 0;
	for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count++;
	return count;
}

/** Code tool writes under way, per project file: the agent's parallel edits of one file run one after another. */
const fileQueues = new Map<string, Promise<unknown>>();

/**
 * Runs `task` after the code tools' earlier writes to the same file, so an edit reads what the previous one wrote
 * instead of conflicting with it. Writes by the user or anything else still conflict as before.
 */
async function oneEditAtATime<T>(dir: string, file: string, task: () => Promise<T>): Promise<T> {
	const rel = file
		.split(/[\\/]/)
		.filter((s) => s && s !== ".")
		.join("/");
	const key = `${dir}\0${process.platform === "win32" ? rel.toLowerCase() : rel}`;
	const run = (fileQueues.get(key) ?? Promise.resolve()).then(task, task);
	const settled = run.catch(() => {});
	fileQueues.set(key, settled);
	try {
		return await run;
	} finally {
		if (fileQueues.get(key) === settled) fileQueues.delete(key);
	}
}

/** Applies an exact replacement; throws without changing anything when the text is missing or ambiguous. */
export function applyEdit(
	path: string,
	content: string,
	edit: { old_string: string; new_string: string; replace_all?: boolean | undefined },
): { content: string; count: number; at: number; inserted: string } {
	let { old_string: from, new_string: to } = edit;
	if (from === to) throw new Error("old_string and new_string are identical: there is nothing to change.");
	let count = countOccurrences(content, from);
	// Files with Windows line breaks: models copy lines with \n only.
	if (count === 0 && content.includes("\r\n") && !from.includes("\r")) {
		const crlf = (s: string) => s.replace(/\n/g, "\r\n");
		count = countOccurrences(content, crlf(from));
		if (count) {
			from = crlf(from);
			to = crlf(to);
		}
	}
	if (count === 0) {
		throw new Error(
			`old_string wasn't found in ${path}. Read the file again and copy the exact text (without the line numbers), including indentation and line breaks.`,
		);
	}
	if (count > 1 && !edit.replace_all) {
		throw new Error(
			`old_string appears ${count} times in ${path}. Include more surrounding lines to make it unique, or pass replace_all: true to replace every occurrence.`,
		);
	}
	const at = content.indexOf(from);
	const next = edit.replace_all ? content.split(from).join(to) : content.slice(0, at) + to + content.slice(at + from.length);
	return { content: next, count, at, inserted: to };
}

/** A few numbered lines around the first replacement, so the agent sees the result without reading the file again. */
function editSnippet(content: string, at: number, inserted: string): string {
	const lines = splitLines(content);
	const start = content.slice(0, at).split("\n").length;
	const end = start + inserted.split("\n").length - 1;
	const first = Math.max(1, start - 2);
	const last = Math.min(lines.length, end + 2);
	if (last < first) return "";
	return numbered(lines.slice(first - 1, last), first, String(last).length);
}

// ---------- Site ----------

/** The dev server URL of a route; the route can't point anywhere else. */
export function routeUrl(base: string, route: string): string {
	const origin = new URL(base).origin;
	const url = new URL(route, origin);
	if (url.origin !== origin) throw new Error(`"${route}" isn't a route of this website.`);
	return url.href;
}

async function toJpeg(png: Uint8Array): Promise<string> {
	const jpeg = await sharp(png)
		.resize(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE, { fit: "inside", withoutEnlargement: true })
		.flatten({ background: "#ffffff" })
		.jpeg({ quality: 80 })
		.toBuffer();
	return jpeg.toString("base64");
}

const errorLine = /\b(error|failed|unhandled|exception|cannot find|module not found)\b|⨯|✖/i;

/** Runs the project's own TypeScript compiler without emitting, killed after TSC_TIMEOUT_MS. */
export async function typecheck(dir: string, signal: AbortSignal | undefined): Promise<string> {
	const tsc = join(dir, "node_modules", "typescript", "bin", "tsc");
	if (!existsSync(tsc)) return "TypeScript: not installed in the project (its dependencies are missing), so it wasn't checked.";
	const proc = Bun.spawn([process.execPath, tsc, "--noEmit", "--pretty", "false"], {
		cwd: dir,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		proc.kill();
	}, TSC_TIMEOUT_MS);
	const onAbort = () => proc.kill();
	signal?.addEventListener("abort", onAbort, { once: true });
	try {
		const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		if (signal?.aborted) throw new Error("Aborted");
		if (timedOut) return `TypeScript: the check didn't finish within ${TSC_TIMEOUT_MS / 1000} s.`;
		if (code === 0) return "TypeScript: no errors.";
		const lines = `${out}${err}`.split(/\r?\n/).filter((l) => l.trim());
		const errors = lines.filter((l) => /error TS\d+/.test(l)).length;
		const shown = lines.slice(0, MAX_TSC_LINES).join("\n");
		const more = lines.length > MAX_TSC_LINES ? `\n… ${lines.length - MAX_TSC_LINES} more lines` : "";
		return `TypeScript: ${errors || "some"} error${errors === 1 ? "" : "s"}:\n${shown}${more}`;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

async function routeStatus(base: string, route: string, signal: AbortSignal | undefined): Promise<string> {
	const timeout = AbortSignal.timeout(ROUTE_TIMEOUT_MS);
	try {
		const res = await fetch(routeUrl(base, route), {
			redirect: "manual",
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
		});
		await res.body?.cancel();
		const location = res.headers.get("location");
		return `${route}: HTTP ${res.status}${location ? ` → ${location}` : ""}`;
	} catch (err) {
		if (signal?.aborted) throw new Error("Aborted");
		return `${route}: no response (${timeout.aborted ? `timed out after ${ROUTE_TIMEOUT_MS / 1000} s` : err instanceof Error ? err.message : String(err)})`;
	}
}

// ---------- Media ----------

/** Attachment paths named in the studio context; they live in the project's private folder. */
const ATTACHMENT_SOURCE = /^(?:\.[\\/])?\.vermilion[\\/]attachments[\\/]/;

function describeMedia(m: MediaFile): string {
	const size = m.width && m.height ? `, ${m.width}×${m.height}` : "";
	return `${m.url} (${m.path}; ${m.type}${size}, ${formatSize(m.bytes)})`;
}

/** How to put the file on a page. */
function mediaSnippet(m: MediaFile): string {
	if (m.kind === "video") {
		return `<video autoPlay muted loop playsInline preload="metadata" poster="…"><source src="${m.url}" type="${m.type}" /></video>\nGive it a poster image and show the poster instead when the user prefers reduced motion.`;
	}
	if (!m.width || !m.height) return `<img src="${m.url}" alt="…" />`;
	return `import Image from "next/image";\n<Image src="${m.url}" width={${m.width}} height={${m.height}} alt="…" />\nWrite a meaningful alt; add priority for the hero image and sizes when it isn't full width.`;
}

// ---------- Skills ----------

const Dependencies = z.record(z.string(), z.string()).optional().catch(undefined);
const PackageJson = z.object({ dependencies: Dependencies, devDependencies: Dependencies });

/** The packages of `wanted` that the project's package.json doesn't list yet (as a dependency of either kind). */
async function missingPackages(code: CodeProjects, dir: string, wanted: readonly string[]): Promise<string[]> {
	if (!wanted.length) return [];
	const installed = new Set<string>();
	try {
		const pkg = PackageJson.safeParse(JSON.parse((await code.readFile(dir, "package.json")).content));
		for (const name of Object.keys({ ...pkg.data?.dependencies, ...pkg.data?.devDependencies })) installed.add(name);
	} catch (err) {
		// No package.json, or one that isn't JSON: the package manager reports what is wrong with it.
		if (!(err instanceof SyntaxError) && !(err instanceof CodeProjectError && err.code === "not_found")) throw err;
	}
	return wanted.filter((spec) => !installed.has(packageNameOf(spec)));
}

/** The library's index: one line per skill under its category. */
export function skillIndex(skills: readonly SkillMeta[]): string {
	const lines: string[] = [];
	for (const category of SKILL_CATEGORIES) {
		const inCategory = skills.filter((s) => s.category === category);
		if (!inCategory.length) continue;
		lines.push(`## ${category}`);
		for (const s of inCategory) {
			const needs = [...s.packages, ...s.devPackages];
			lines.push(`- ${s.id}: ${s.summary}${needs.length ? ` [${needs.join(", ")}]` : s.files.length ? "" : " [guide, no code]"}`);
		}
	}
	return lines.join("\n");
}

const fenceFor = (name: string): string => (name.endsWith(".tsx") ? "tsx" : "ts");

/** The whole skill as the agent reads it: what it is, the guide, then every reference file. */
function describeSkill(skill: Skill): string {
	const head = [`# ${skill.title} (${skill.id})`, skill.summary, `Category: ${skill.category}`];
	if (skill.packages.length) head.push(`Packages: ${skill.packages.join(", ")}`);
	if (skill.devPackages.length) head.push(`Dev packages: ${skill.devPackages.join(", ")}`);
	if (!skill.files.length) return `${head.join("\n")}\nA guide without code: apply it as you design.\n\n${skill.guide}`;
	head.push(`skill_add copies: ${skill.files.map((f) => f.path).join(", ")}`);
	const code = skill.files.map((f) => `### ${f.path}\n\`\`\`${fenceFor(f.name)}\n${f.content.trimEnd()}\n\`\`\``);
	return `${head.join("\n")}\n\n${skill.guide}\n\n## Reference code\n${code.join("\n\n")}`;
}

// ---------- Handlers ----------

const I = CODE_TOOL_INPUTS;

export const CODE_HANDLERS: Record<CodeToolName, Run> = {
	code_list_files: handler("code_list_files", I.code_list_files, async (_args, { code, open }) => ({
		text: fileTree((await code.listFiles(open.dir)).files),
	})),

	code_read_file: handler("code_read_file", I.code_read_file, async ({ path, offset, limit }, { code, open }) => {
		const file = await code.readFile(open.dir, path);
		return { text: readWindow(file.path, file.content, offset, limit) };
	}),

	code_write_file: handler("code_write_file", I.code_write_file, async ({ path, content }, { code, open, changed }) => {
		const file = await oneEditAtATime(open.dir, path, () => code.writeFile(open.dir, { path, content, baseUpdatedAt: null }, "agent"));
		changed();
		const lines = splitLines(file.content).length;
		return { text: `Wrote ${file.path} (${lines} line${lines === 1 ? "" : "s"}).` };
	}),

	code_edit_file: handler("code_edit_file", I.code_edit_file, async (args, { code, open, changed }) => {
		const { saved, edit } = await oneEditAtATime(open.dir, args.path, async () => {
			const file = await code.readFile(open.dir, args.path);
			const edit = applyEdit(file.path, file.content, args);
			// Based on the version just read: a concurrent change by the user fails instead of being overwritten.
			const saved = await code.writeFile(open.dir, { path: file.path, content: edit.content, baseUpdatedAt: file.updatedAt }, "agent");
			return { saved, edit };
		});
		changed();
		const what = `${edit.count} occurrence${edit.count === 1 ? "" : "s"}`;
		const snippet = editSnippet(saved.content, edit.at, edit.inserted);
		return { text: `Edited ${saved.path}: replaced ${what}.${snippet ? `\n${snippet}` : ""}` };
	}),

	code_delete_file: handler("code_delete_file", I.code_delete_file, async ({ path }, { code, open, changed }) => {
		await oneEditAtATime(open.dir, path, () => code.deleteFile(open.dir, path, "agent"));
		changed();
		return { text: `Deleted ${path}.` };
	}),

	site_pages: handler("site_pages", I.site_pages, async (_args, { code, open }) => {
		const { pages } = await code.listPages(open.dir);
		if (!pages.length) return { text: "The project has no pages yet: add app/page.tsx." };
		const width = Math.max(...pages.map((p) => p.route.length));
		return { text: pages.map((p) => `${p.route.padEnd(width)}  ${p.file}`).join("\n") };
	}),

	site_screenshot: handler("site_screenshot", I.site_screenshot, async (args, { code, open, renderer, signal }) => {
		const { route = "/", widths = SCREENSHOT_WIDTHS.default, full_page: fullPage = false } = args;
		const base = await code.dev.ensure(open.dir);
		const url = routeUrl(base, route);
		const lines = [`${route} (${url})${fullPage ? ", full page" : ""}; one image per width, in this order:`];
		const images: NonNullable<ToolOutput["images"]> = [];
		for (const width of widths) {
			const shot = await renderer.screenshot(url, { width, fullPage, signal });
			images.push({ data: await toJpeg(shot.png), mimeType: "image/jpeg" });
			const status = shot.status === null ? "no HTTP status" : `HTTP ${shot.status}`;
			const errors = shot.consoleErrors.length
				? `console errors:\n${shot.consoleErrors.map((e) => `    ${e.split("\n")[0]}`).join("\n")}`
				: "no console errors";
			lines.push(`- ${width}px: ${status}, ${errors}`);
		}
		return { text: lines.join("\n"), images };
	}),

	site_check: handler("site_check", I.site_check, async (args, { code, open, signal }) => {
		const base = await code.dev.ensure(open.dir);
		const routes =
			args.routes ??
			(await code.listPages(open.dir)).pages
				.map((p) => p.route)
				.filter((r) => !r.includes("["))
				.slice(0, 20);
		const statuses = async () => {
			const out: string[] = [];
			for (const route of routes) out.push(await routeStatus(base, route, signal));
			return out;
		};
		const [types, pages] = await Promise.all([typecheck(open.dir, signal), statuses()]);
		const dev = code.dev.status(open.dir);
		const logErrors = dev.log.filter((l) => errorLine.test(l)).slice(-MAX_LOG_ERRORS);
		const devText =
			dev.state === "failed"
				? `Dev server: failed${dev.error ? `: ${dev.error}` : ""}`
				: logErrors.length
					? `Recent dev server errors (newest last; some may be fixed already):\n${logErrors.join("\n")}`
					: "Dev server: no recent errors.";
		const pagesText = pages.length ? `Pages:\n${pages.join("\n")}` : "Pages: none to load.";
		return { text: [types, pagesText, devText].join("\n\n") };
	}),

	code_add_media: handler("code_add_media", I.code_add_media, async ({ source, name }, { code, open, changed, signal }) => {
		const src = source.trim();
		const loaded = ATTACHMENT_SOURCE.test(src)
			? { ...(await code.readAttachment(open.dir, src)), name: "" }
			: await loadMedia(src, { videos: true, signal });
		const kind = loaded.type.startsWith("video/") ? "video" : "image";
		const media = await code.saveMedia(open.dir, name ?? (loaded.name || kind), loaded.bytes, loaded.type, "agent");
		changed();
		return { text: `Saved ${describeMedia(media)}. Use it like this:\n${mediaSnippet(media)}`, details: media };
	}),

	code_list_media: handler("code_list_media", I.code_list_media, async (_args, { code, open }) => {
		const media = await code.listMedia(open.dir);
		if (!media.length) return { text: "The site has no images or videos in public/ yet. Add them with code_add_media.", details: media };
		const lines = media.map((m) => `- ${describeMedia(m)}`);
		return { text: `${media.length} file${media.length === 1 ? "" : "s"} (public/ is served at /):\n${lines.join("\n")}`, details: media };
	}),

	code_add_package: handler("code_add_package", I.code_add_package, async ({ packages, dev = false }, { code, open, changed }) => {
		const versions = await code.addPackages(open.dir, packages, { dev }, "agent");
		changed();
		const added = Object.entries(versions).map(([name, version]) => `${name}@${version}`);
		const server = code.dev.status(open.dir);
		const after =
			server.state === "running"
				? " The dev server restarted."
				: server.state === "failed"
					? ` The dev server failed to restart: ${server.error}`
					: "";
		return { text: `Added ${added.join(", ")}${dev ? " as devDependencies" : ""}.${after}` };
	}),

	skill_list: handler("skill_list", I.skill_list, async ({ category, query }, { skills }) => {
		const all = await skills.list();
		const found = all.filter((s) => (!category || s.category === category) && (!query?.trim() || matchesSkill(s, query)));
		if (!found.length) {
			return {
				text: `No skill matches. The library has ${all.length} skills; call skill_list without filters to see them all.`,
				details: [],
			};
		}
		const intro = `${found.length} skill${found.length === 1 ? "" : "s"}. skill_read an id for its guide and reference code; skill_add copies the code into the site and installs its packages [listed in brackets].`;
		return { text: `${intro}\n\n${skillIndex(found)}`, details: found };
	}),

	skill_read: handler("skill_read", I.skill_read, async ({ id }, { skills }) => ({ text: describeSkill(await skills.get(id)) })),

	skill_add: handler("skill_add", I.skill_add, async ({ id, files, overwrite = false }, { skills, code, open, changed }) => {
		const skill = await skills.get(id);
		if (!skill.files.length)
			return { text: `"${skill.title}" is a guide without code, so there is nothing to copy: skill_read it and apply it.` };
		const unknown = files?.filter((name) => !skill.files.some((f) => f.name === name)) ?? [];
		if (unknown.length) {
			throw new Error(
				`${skill.id} has no file ${unknown.map((n) => `"${n}"`).join(", ")}. Its files: ${skill.files.map((f) => f.name).join(", ")}.`,
			);
		}
		const wanted = files ? skill.files.filter((f) => files.includes(f.name)) : skill.files;

		// Packages first: the dev server is down while they install, so it never compiles the files without them.
		const lines: string[] = [];
		let installed: [string, string][] = [];
		try {
			const deps = await missingPackages(code, open.dir, skill.packages);
			const devDeps = await missingPackages(code, open.dir, skill.devPackages);
			if (deps.length) installed = Object.entries(await code.addPackages(open.dir, deps, { dev: false }, "agent"));
			if (devDeps.length) installed.push(...Object.entries(await code.addPackages(open.dir, devDeps, { dev: true }, "agent")));
		} catch (err) {
			throw new Error(
				`Couldn't install the packages of ${skill.id} (${[...skill.packages, ...skill.devPackages].join(", ")}), so no file was copied: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
		if (installed.length) changed();

		for (const file of wanted) {
			const outcome = await oneEditAtATime(open.dir, file.path, async () => {
				let existing: string | null = null;
				try {
					existing = (await code.readFile(open.dir, file.path)).content.replace(/\r\n/g, "\n");
				} catch (err) {
					if (!(err instanceof CodeProjectError && err.code === "not_found")) throw err;
				}
				if (existing === file.content) return "already there, unchanged";
				if (existing !== null && !overwrite)
					return "kept: the project's file differs from the library's (pass overwrite: true to replace it)";
				await code.writeFile(open.dir, { path: file.path, content: file.content, baseUpdatedAt: null }, "agent");
				return existing === null ? "added" : "replaced";
			});
			if (outcome === "added" || outcome === "replaced") changed();
			lines.push(`- ${file.path}: ${outcome}`);
		}

		const needs = skill.packages.length + skill.devPackages.length;
		const packagesLine = installed.length
			? `Installed ${installed.map(([name, version]) => `${name}@${version}`).join(", ")}.`
			: needs
				? "Its packages were installed already."
				: "It needs no packages.";
		const server = code.dev.status(open.dir);
		const devLine = installed.length && server.state === "failed" ? ` The dev server failed to restart: ${server.error}` : "";
		return {
			text: `${skill.title} (${skill.id}):\n${lines.join("\n")}\n${packagesLine}${devLine}\n\nThe files are the site's own code now: adapt them to the design.\n\n## Usage\n${skill.usage}`,
			details: { id: skill.id, files: wanted.map((f) => f.path), installed: Object.fromEntries(installed) },
		};
	}),
};
