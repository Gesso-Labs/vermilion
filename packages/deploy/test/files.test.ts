import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { collectFiles, filesProblem, type HashCache, isIgnored, parseGitignore } from "../src/index.ts";

describe("gitignore rules", () => {
	const ignored = (text: string, rel: string, isDir = false) => isIgnored([{ base: "", rules: parseGitignore(text) }], rel, isDir);

	test("names, globs, anchors, folders and negation", () => {
		expect(ignored("*.log", "a/b/debug.log")).toBe(true);
		expect(ignored("/out", "out", true)).toBe(true);
		expect(ignored("/out", "app/out", true)).toBe(false);
		expect(ignored("build/", "build", true)).toBe(true);
		expect(ignored("build/", "build", false)).toBe(false);
		expect(ignored("docs/*.md", "docs/a.md")).toBe(true);
		expect(ignored("docs/*.md", "docs/x/a.md")).toBe(false);
		expect(ignored("**/cache", "a/b/cache", true)).toBe(true);
		expect(ignored("logs/**", "logs/a/b.txt")).toBe(true);
		expect(ignored("*.tsbuildinfo\n# comment\n\n!keep.tsbuildinfo", "keep.tsbuildinfo")).toBe(false);
		expect(ignored("*.tsbuildinfo\n!keep.tsbuildinfo", "x.tsbuildinfo")).toBe(true);
		expect(ignored("file[0-9].txt", "file3.txt")).toBe(true);
		expect(ignored("file?.txt", "file/x.txt")).toBe(false);
	});

	test("a nested .gitignore applies under its folder", () => {
		const files = [
			{ base: "", rules: parseGitignore("*.tmp") },
			{ base: "lib", rules: parseGitignore("!keep.tmp\n/generated") },
		];
		expect(isIgnored(files, "lib/keep.tmp", false)).toBe(false);
		expect(isIgnored(files, "app/keep.tmp", false)).toBe(true);
		expect(isIgnored(files, "lib/generated", true)).toBe(true);
		expect(isIgnored(files, "generated", true)).toBe(false);
	});
});

describe("collectFiles", () => {
	let dir: string;
	const put = async (rel: string, content = rel) => {
		await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
		await writeFile(path.join(dir, rel), content);
	};

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-deploy-files-"));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("uploads the source only: no dependencies, build output, Vermilion state, secrets or ignored files", async () => {
		await put(".gitignore", "/node_modules\n/.next/\n*.log\n/coverage\n");
		await put("app/page.tsx", "export default function Page() {}\n");
		await put("public/images/hero.webp");
		await put("package.json", "{}");
		await put("next-env.d.ts");
		for (const secret of [".env", ".env.local", ".env.production", "app/.env.development"]) await put(secret, "SECRET=1");
		for (const never of ["node_modules/next/index.js", ".next/cache/x", ".vermilion/deploy.json", ".git/HEAD", "lib/node_modules/a.js"]) {
			await put(never);
		}
		await put("debug.log");
		await put("coverage/index.html");
		await put("project.json", "{}");
		await put("thumbnail.png");
		await put("app/project.json", "{}");

		const files = await collectFiles(dir);
		expect(files.files.map((f) => f.path)).toEqual([
			".gitignore",
			"app/page.tsx",
			"app/project.json",
			"next-env.d.ts",
			"package.json",
			"public/images/hero.webp",
		]);
		expect(files.envFiles).toEqual([".env", ".env.local", ".env.production", "app/.env.development"]);
		const page = files.files.find((f) => f.path === "app/page.tsx");
		expect(page?.sha).toBe(createHash("sha1").update("export default function Page() {}\n").digest("hex"));
		expect(files.bytes).toBe(files.files.reduce((sum, f) => sum + f.size, 0));
	});

	test("the fingerprint follows content and paths; the cache skips unchanged files", async () => {
		await put("app/page.tsx", "one");
		const cache: HashCache = new Map();
		const first = await collectFiles(dir, { cache });
		expect((await collectFiles(dir, { cache })).fingerprint).toBe(first.fingerprint);
		await put("app/page.tsx", "two");
		const changed = await collectFiles(dir, { cache });
		expect(changed.fingerprint).not.toBe(first.fingerprint);
		await put("app/other.tsx", "x");
		expect((await collectFiles(dir, { cache })).fingerprint).not.toBe(changed.fingerprint);
	});

	test("refuses an empty project", async () => {
		await put(".env", "A=1");
		expect(filesProblem(await collectFiles(dir))?.message).toBe("This project has no files to publish yet.");
	});
});
