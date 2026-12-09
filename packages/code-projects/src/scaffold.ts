/** New code projects (websites and web apps) from the templates in `templates/<template>/`. */
import type { Dirent } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppTemplate, WebsiteTemplate } from "@design-studio/workspace";
import { z } from "zod";
import { CodeProjectError, isNotFound } from "./errors.ts";

export const TEMPLATES_DIR = path.join(import.meta.dir, "..", "templates");

/** The templates of every code project type. */
export const CodeTemplate = z.union([WebsiteTemplate, AppTemplate]);
export type CodeTemplate = z.infer<typeof CodeTemplate>;

/** Files whose `{{name}}` sits inside double-quoted JS/JSON strings, so the name is escaped for one. */
const STRING_ESCAPED = new Set([".json", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const TEXT = new Set([...STRING_ESCAPED, ".css", ".md", ".txt", ".svg", ".gitignore"]);

/** A valid npm package name from the project name: "Café Site!" → "cafe-site". */
export function packageName(name: string): string {
	const slug = name
		.normalize("NFKD")
		.replace(/\p{M}+/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60)
		.replace(/-+$/, "");
	return slug || "website";
}

async function templateFiles(root: string): Promise<string[]> {
	const files: string[] = [];
	const pending = [""];
	while (pending.length) {
		const rel = pending.pop() ?? "";
		const dirents: Dirent[] = await readdir(path.join(root, rel), { withFileTypes: true });
		for (const d of dirents) {
			const child = rel ? `${rel}/${d.name}` : d.name;
			if (d.isDirectory()) {
				if (d.name !== "node_modules" && d.name !== ".next") pending.push(child);
			} else if (d.isFile()) files.push(child);
		}
	}
	return files;
}

/**
 * Copies the template into `dir`, which must exist and be empty. `{{name}}` becomes the project name (escaped for
 * the string literal it sits in, in code and JSON files) and `{{packageName}}` an npm-safe slug of it.
 */
export async function scaffold(dir: string, template: CodeTemplate, name: string): Promise<void> {
	const source = path.join(TEMPLATES_DIR, CodeTemplate.parse(template));
	let existing: string[];
	try {
		existing = await readdir(dir);
	} catch (err) {
		if (isNotFound(err)) throw new CodeProjectError("not_found", "The project folder is missing.");
		throw err;
	}
	if (existing.length) throw new CodeProjectError("invalid", "A project can only be created in an empty folder.");
	const escaped = JSON.stringify(name).slice(1, -1);
	const slug = packageName(name);
	for (const file of await templateFiles(source)) {
		const ext = path.extname(file).toLowerCase() || path.basename(file);
		const bytes = await readFile(path.join(source, file));
		const target = path.join(dir, ...file.split("/"));
		await mkdir(path.dirname(target), { recursive: true });
		if (!TEXT.has(ext)) {
			await writeFile(target, bytes);
			continue;
		}
		const value = STRING_ESCAPED.has(ext) ? escaped : name;
		// Replacer functions: a name containing "$&" must stay literal.
		const text = bytes
			.toString("utf8")
			.replaceAll("{{name}}", () => value)
			.replaceAll("{{packageName}}", () => slug);
		await writeFile(target, text);
	}
}
