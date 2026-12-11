/**
 * The skill library (`kits/web-motion`): motion, 3D and art-direction skills the agent reads and copies into code
 * projects instead of writing them from scratch.
 *
 * One folder per skill. `skill.md` starts with a frontmatter block (see `SkillMeta`) and continues with the guide.
 * Every other `*.tsx` / `*.ts` file in the folder is reference code that `skill_add` copies into the project, except
 * `demo.tsx`: a page that renders the skill with sample props, used by the verification harness only.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PACKAGE_SPEC } from "@design-studio/code-projects";
import { z } from "zod";
import { SKILL_CATEGORIES, type SkillCategory } from "../skill-meta.ts";

export { SKILL_CATEGORIES, type SkillCategory };

export const SKILL_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** A reference file: a TypeScript module directly in the skill's folder. */
const SKILL_FILE = /^[A-Za-z][\w.-]*\.tsx?$/;
/** The harness's sample page; never copied into a project. */
export const SKILL_DEMO_FILE = "demo.tsx";
export const MAX_SUMMARY_CHARS = 120;
export const DEFAULT_SKILL_TARGET = "components/motion";
export const DEFAULT_SKILLS_ROOT = path.join(import.meta.dir, "..", "..", "..", "..", "kits", "web-motion");

const packages = z.array(z.string().regex(PACKAGE_SPEC)).max(8).default([]);

/** The frontmatter of `skill.md`. */
const Frontmatter = z.strictObject({
	id: z.string().regex(SKILL_ID).max(48),
	title: z.string().min(1).max(60),
	summary: z.string().min(1).max(MAX_SUMMARY_CHARS),
	category: z.enum(SKILL_CATEGORIES),
	/** npm packages the reference code imports. */
	packages,
	/** Type packages and other devDependencies. */
	devPackages: packages,
	tags: z.array(z.string().min(1).max(30)).max(12).default([]),
	/** The project folder the reference files are copied into. */
	target: z
		.string()
		.regex(/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/)
		.max(80)
		.default(DEFAULT_SKILL_TARGET),
	/** What "Add to site" puts in the agent's composer. */
	prompt: z.string().min(1).max(300),
});

export type SkillMeta = z.output<typeof Frontmatter> & {
	/** Names of the reference files, sorted; empty for a guide without code (art direction). */
	files: string[];
};

export interface SkillFile {
	name: string;
	/** Where it goes in a project: `<target>/<name>`. */
	path: string;
	content: string;
}

export interface Skill extends Omit<SkillMeta, "files"> {
	/** The body of `skill.md`, without the frontmatter. */
	guide: string;
	/** The guide's "## Usage" section: how to import and render the reference code. Empty for guides without code. */
	usage: string;
	files: SkillFile[];
	/** The harness's sample page (`demo.tsx`), or null. */
	demo: string | null;
}

export interface SkillLibrary {
	/** Every skill, in category order (`SKILL_CATEGORIES`), then by id. */
	list(): Promise<SkillMeta[]>;
	/** One skill with its guide and reference files; rejects for an unknown id. */
	get(id: string): Promise<Skill>;
}

export class SkillError extends Error {
	override name = "SkillError";
}

const unquote = (value: string): string => {
	const v = value.trim();
	const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0];
	return quoted ? v.slice(1, -1) : v;
};

/** `skill.md` split into its raw frontmatter values and the guide below it. */
export interface ParsedSkillFile {
	data: Record<string, string | string[]>;
	body: string;
}

/**
 * Splits `skill.md` into its frontmatter and body. The frontmatter is a strict subset of YAML: one `key: value` per
 * line, where a value is a string (optionally quoted) or a one-line list `[a, "b", c]`.
 */
export function parseSkillFile(source: string): ParsedSkillFile {
	const text = source.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
	const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
	if (!match) throw new SkillError("skill.md must start with a frontmatter block between --- lines.");
	const data: Record<string, string | string[]> = {};
	for (const line of (match[1] ?? "").split("\n")) {
		if (!line.trim() || line.trimStart().startsWith("#")) continue;
		const colon = line.indexOf(":");
		const key = line.slice(0, colon).trim();
		if (colon < 1 || !/^[A-Za-z]\w*$/.test(key)) throw new SkillError(`Frontmatter line "${line}" isn't "key: value".`);
		const value = line.slice(colon + 1).trim();
		if (value.startsWith("[")) {
			if (!value.endsWith("]")) throw new SkillError(`The list of "${key}" must close on the same line.`);
			const inner = value.slice(1, -1).trim();
			data[key] = inner ? inner.split(",").map(unquote) : [];
		} else {
			data[key] = unquote(value);
		}
	}
	return { data, body: text.slice(match[0].length).trim() };
}

/** The text under a `## <heading>` of the guide, up to the next `## ` heading; empty when the guide has none. */
export function guideSection(guide: string, heading: string): string {
	const lines = guide.split("\n");
	const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
	if (start === -1) return "";
	const rest = lines.slice(start + 1);
	const end = rest.findIndex((l) => l.startsWith("## "));
	return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

async function loadSkill(root: string, folder: string): Promise<Skill> {
	const dir = path.join(root, folder);
	const where = `kits/web-motion/${folder}`;
	let source: string;
	try {
		source = await readFile(path.join(dir, "skill.md"), "utf8");
	} catch {
		throw new SkillError(`${where} has no skill.md.`);
	}
	let parsed: ParsedSkillFile;
	try {
		parsed = parseSkillFile(source);
	} catch (err) {
		throw new SkillError(`${where}/skill.md: ${err instanceof Error ? err.message : String(err)}`);
	}
	const meta = Frontmatter.safeParse(parsed.data);
	if (!meta.success) {
		const problems = meta.error.issues.map((i) => `${i.path.join(".") || "frontmatter"}: ${i.message}`).join("; ");
		throw new SkillError(`${where}/skill.md: ${problems}`);
	}
	if (meta.data.id !== folder) throw new SkillError(`${where}/skill.md: the id "${meta.data.id}" must be the folder's name.`);
	const names = (await readdir(dir, { withFileTypes: true }))
		.filter((e) => e.isFile() && SKILL_FILE.test(e.name))
		.map((e) => e.name)
		.sort();
	const files: SkillFile[] = [];
	let demo: string | null = null;
	for (const name of names) {
		const content = (await readFile(path.join(dir, name), "utf8")).replace(/\r\n/g, "\n");
		if (name === SKILL_DEMO_FILE) demo = content;
		else files.push({ name, path: `${meta.data.target}/${name}`, content });
	}
	const usage = guideSection(parsed.body, "Usage");
	const guideOnly = meta.data.category === "art-direction";
	if (guideOnly && files.length) throw new SkillError(`${where}: art-direction skills are guides without code.`);
	if (!guideOnly && !files.length) throw new SkillError(`${where}: a ${meta.data.category} skill needs reference code (*.tsx / *.ts).`);
	if (!guideOnly && !usage) throw new SkillError(`${where}/skill.md: add a "## Usage" section with the import and a JSX example.`);
	return { ...meta.data, guide: parsed.body, usage, files, demo };
}

const byCategoryThenId = (a: SkillMeta, b: SkillMeta): number =>
	SKILL_CATEGORIES.indexOf(a.category) - SKILL_CATEGORIES.indexOf(b.category) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Whether the skill matches every word of `query` (in its id, title, summary, category or tags). */
export function matchesSkill(skill: SkillMeta, query: string): boolean {
	const haystack = [skill.id, skill.title, skill.summary, skill.category, ...skill.tags].join(" ").toLowerCase();
	return query
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.every((word) => haystack.includes(word));
}

/** The library in `root` (default: the repo's `kits/web-motion`), read once on first use. */
export function createSkillLibrary(root: string = DEFAULT_SKILLS_ROOT): SkillLibrary {
	let loaded: Promise<Map<string, Skill>> | null = null;
	const load = (): Promise<Map<string, Skill>> => {
		loaded ??= (async () => {
			const folders = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && SKILL_ID.test(e.name));
			const skills = await Promise.all(folders.map((f) => loadSkill(root, f.name)));
			return new Map(skills.map((s) => [s.id, s]));
		})();
		// A failed read (a broken skill.md) is reported on every call rather than cached.
		loaded.catch(() => {
			loaded = null;
		});
		return loaded;
	};
	return {
		async list() {
			const skills = await load();
			return [...skills.values()]
				.map(({ guide: _g, usage: _u, demo: _d, files, ...meta }) => ({ ...meta, files: files.map((f) => f.name) }))
				.sort(byCategoryThenId);
		},
		async get(id) {
			const skill = (await load()).get(id);
			if (!skill) throw new SkillError(`The library has no skill "${id}". Call skill_list for the ids.`);
			return skill;
		},
	};
}
