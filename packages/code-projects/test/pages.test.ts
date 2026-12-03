import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "../src/index.ts";

const code = createCodeProjects();

describe("pages", () => {
	let dir: string;
	const put = async (p: string) => {
		await mkdir(path.dirname(path.join(dir, p)), { recursive: true });
		await writeFile(path.join(dir, p), "export default function Page() {}\n");
	};

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-pages-"));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("routes from App Router page files", async () => {
		for (const file of [
			"app/page.tsx",
			"app/pricing/page.tsx",
			"app/(marketing)/about/page.tsx",
			"app/(marketing)/(nested)/team/page.mdx",
			"app/blog/[slug]/page.tsx",
			"app/docs/[...path]/page.js",
			"app/blog/layout.tsx",
			"app/api/hello/route.ts",
			"app/api/[id]/route.ts",
			"app/_components/page.tsx",
			"app/@modal/login/page.tsx",
			"app/(.)photo/page.tsx",
			"app/pricing/page.test.tsx",
		]) {
			await put(file);
		}
		expect((await code.listPages(dir)).pages).toEqual([
			{ route: "/", file: "app/page.tsx" },
			{ route: "/about", file: "app/(marketing)/about/page.tsx" },
			{ route: "/blog/[slug]", file: "app/blog/[slug]/page.tsx" },
			{ route: "/docs/[...path]", file: "app/docs/[...path]/page.js" },
			{ route: "/pricing", file: "app/pricing/page.tsx" },
			{ route: "/team", file: "app/(marketing)/(nested)/team/page.mdx" },
		]);
	});

	test("src/app works, and a project without an app folder has no pages", async () => {
		expect((await code.listPages(dir)).pages).toEqual([]);
		await put("src/app/page.tsx");
		expect((await code.listPages(dir)).pages).toEqual([{ route: "/", file: "src/app/page.tsx" }]);
	});
});
