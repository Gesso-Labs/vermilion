import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_TEXT_FILE_BYTES } from "@design-studio/workspace";
import { CodePathError, CodeProjectError, ConflictError, createCodeProjects } from "../src/index.ts";

const code = createCodeProjects();

async function rejection(promise: Promise<unknown>): Promise<CodeProjectError> {
	try {
		await promise;
	} catch (err) {
		if (err instanceof CodeProjectError) return err;
		throw err;
	}
	throw new Error("expected the operation to fail");
}

describe("project files", () => {
	let temp: string;
	let dir: string;
	let outside: string;

	beforeEach(async () => {
		temp = await mkdtemp(path.join(tmpdir(), "vermilion-code-"));
		dir = path.join(temp, "site");
		outside = path.join(temp, "outside");
		await mkdir(path.join(dir, "app"), { recursive: true });
		await mkdir(outside);
		await writeFile(path.join(outside, "secret.txt"), "secret");
		await writeFile(path.join(dir, "app", "page.tsx"), "export default function Page() {}\n");
	});
	afterEach(async () => {
		await rm(temp, { recursive: true, force: true });
	});

	test("refuses paths that leave the project or touch private files", async () => {
		const escaping = [
			"/etc/passwd",
			"\\Windows\\win.ini",
			"C:/Windows/win.ini",
			"c:secret.txt",
			"../outside/secret.txt",
			"app/../../outside/secret.txt",
			"app\\..\\..\\outside\\secret.txt",
			"app/page.tsx:stream",
			"app/page.tsx.",
			"nul",
			".git/config",
			".vermilion/dev.json",
			"project.json",
			"",
		];
		for (const p of escaping) {
			expect(await rejection(code.readFile(dir, p))).toBeInstanceOf(CodePathError);
			expect(await rejection(code.writeFile(dir, { path: p, content: "x", baseUpdatedAt: null }))).toBeInstanceOf(CodePathError);
		}
		// Dependency and build folders can be read but never written.
		expect(await rejection(code.writeFile(dir, { path: "node_modules/x.js", content: "", baseUpdatedAt: null }))).toBeInstanceOf(
			CodePathError,
		);
		expect(await rejection(code.deleteFile(dir, ".next/x.js"))).toBeInstanceOf(CodePathError);
		expect(await readFile(path.join(outside, "secret.txt"), "utf8")).toBe("secret");
	});

	test("refuses symlinks that lead outside the project", async () => {
		await symlink(outside, path.join(dir, "linked"), "junction");
		expect(await rejection(code.readFile(dir, "linked/secret.txt"))).toBeInstanceOf(CodePathError);
		expect(await rejection(code.writeFile(dir, { path: "linked/new.txt", content: "x", baseUpdatedAt: null }))).toBeInstanceOf(
			CodePathError,
		);
		expect(await rejection(code.writeFile(dir, { path: "linked/deeper/new.txt", content: "x", baseUpdatedAt: null }))).toBeInstanceOf(
			CodePathError,
		);
		expect(await rejection(code.deleteFile(dir, "linked/secret.txt"))).toBeInstanceOf(CodePathError);
		expect(await readFile(path.join(outside, "secret.txt"), "utf8")).toBe("secret");
		// The link isn't listed either.
		expect((await code.listFiles(dir)).files.map((f) => f.path)).toEqual(["app/page.tsx"]);
	});

	test("lists source files, sorted, without dependencies, build output, git, Vermilion state or the manifest", async () => {
		const put = async (p: string, data: string | Uint8Array) => {
			await mkdir(path.dirname(path.join(dir, p)), { recursive: true });
			await writeFile(path.join(dir, p), data);
		};
		await put("package.json", "{}");
		await put("project.json", "{}");
		await put("thumbnail.png", new Uint8Array([0x89, 0x50]));
		await put("public/logo.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]));
		await put("data/blob", new Uint8Array([1, 0, 2]));
		await put("components/hero.tsx", "export function Hero() {}");
		await put(".gitignore", "node_modules");
		for (const skipped of [
			"node_modules/next/index.js",
			".next/server/page.js",
			".git/HEAD",
			".vermilion/dev.json",
			"app/node_modules/x.js",
		]) {
			await put(skipped, "x");
		}
		const { files } = await code.listFiles(dir);
		expect(files).toEqual([
			{ path: ".gitignore", size: 12, text: true },
			{ path: "app/page.tsx", size: 34, text: true },
			{ path: "components/hero.tsx", size: 25, text: true },
			{ path: "data/blob", size: 3, text: false },
			{ path: "package.json", size: 2, text: true },
			{ path: "public/logo.png", size: 6, text: false },
		]);
	});

	test("writes, reads and conflicts on a stale base", async () => {
		const created = await code.writeFile(dir, { path: "components/deep/card.tsx", content: "one", baseUpdatedAt: null });
		expect(created.path).toBe("components/deep/card.tsx");
		expect(await code.readFile(dir, "components\\deep\\card.tsx")).toEqual(created);

		const second = await code.writeFile(dir, { path: "components/deep/card.tsx", content: "two", baseUpdatedAt: created.updatedAt });
		expect(Date.parse(second.updatedAt)).toBeGreaterThan(Date.parse(created.updatedAt));
		expect(
			await rejection(code.writeFile(dir, { path: "components/deep/card.tsx", content: "stale", baseUpdatedAt: created.updatedAt })),
		).toBeInstanceOf(ConflictError);
		expect((await code.readFile(dir, "components/deep/card.tsx")).content).toBe("two");

		// A change made on disk by someone else conflicts too, as does a base for a file that is gone.
		await utimes(path.join(dir, "components/deep/card.tsx"), new Date(), new Date(Date.parse(second.updatedAt) + 5000));
		expect(
			(await rejection(code.writeFile(dir, { path: "components/deep/card.tsx", content: "x", baseUpdatedAt: second.updatedAt }))).code,
		).toBe("conflict");
		await code.deleteFile(dir, "components/deep/card.tsx");
		expect(
			(await rejection(code.writeFile(dir, { path: "components/deep/card.tsx", content: "x", baseUpdatedAt: second.updatedAt }))).code,
		).toBe("conflict");
		// null overwrites without a check.
		expect((await code.writeFile(dir, { path: "app/page.tsx", content: "new", baseUpdatedAt: null })).content).toBe("new");
	});

	test("reads text only, within the size limit; deletes files only", async () => {
		await writeFile(path.join(dir, "image.png"), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]));
		await writeFile(path.join(dir, "big.txt"), "x".repeat(MAX_TEXT_FILE_BYTES + 1));
		expect((await rejection(code.readFile(dir, "image.png"))).code).toBe("invalid");
		expect((await rejection(code.readFile(dir, "big.txt"))).code).toBe("too_large");
		expect((await rejection(code.readFile(dir, "missing.ts"))).code).toBe("not_found");
		expect((await rejection(code.readFile(dir, "app"))).code).toBe("invalid");
		expect(
			(await rejection(code.writeFile(dir, { path: "huge.txt", content: "é".repeat(MAX_TEXT_FILE_BYTES / 2 + 1), baseUpdatedAt: null })))
				.code,
		).toBe("too_large");
		expect((await rejection(code.deleteFile(dir, "app"))).code).toBe("invalid");
		expect((await rejection(code.deleteFile(dir, "missing.ts"))).code).toBe("not_found");
		await code.deleteFile(dir, "app/page.tsx");
		expect((await rejection(code.readFile(dir, "app/page.tsx"))).code).toBe("not_found");
	});
});
