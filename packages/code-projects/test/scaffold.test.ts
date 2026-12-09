import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CodeProjectError, createCodeProjects, packageName } from "../src/index.ts";

const code = createCodeProjects();
const COMMON = [
	".gitignore",
	"README.md",
	"app/globals.css",
	"app/layout.tsx",
	"app/page.tsx",
	"next.config.ts",
	"package.json",
	"postcss.config.mjs",
	"tsconfig.json",
];

describe("scaffold", () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-scaffold-"));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("landing: the full site, with the name substituted and escaped for code", async () => {
		const name = 'Café "Nord" $& Co';
		await code.scaffold(dir, "landing", name);
		const files = (await code.listFiles(dir)).files.map((f) => f.path);
		for (const file of COMMON) expect(files).toContain(file);
		for (const file of [
			"app/pricing/page.tsx",
			"components/hero.tsx",
			"components/features.tsx",
			"components/testimonial.tsx",
			"components/pricing.tsx",
			"components/faq.tsx",
			"components/site-footer.tsx",
			"lib/site.ts",
		]) {
			expect(files).toContain(file);
		}
		const pkg = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
		expect(pkg.name).toBe("cafe-nord-co");
		expect(Object.keys(pkg.dependencies).sort()).toEqual(["next", "react", "react-dom"]);
		expect(pkg.devDependencies).toHaveProperty("tailwindcss");
		expect(pkg.devDependencies).toHaveProperty("@tailwindcss/postcss");
		expect(await readFile(path.join(dir, "app/globals.css"), "utf8")).toContain('@import "tailwindcss";');
		const site = await readFile(path.join(dir, "lib/site.ts"), "utf8");
		expect(site).toContain('name: "Café \\"Nord\\" $& Co",');
		expect(site).not.toContain("{{");
		expect(await readFile(path.join(dir, "README.md"), "utf8")).toStartWith(`# ${name}\n`);
		expect((await code.listPages(dir)).pages.map((p) => p.route)).toEqual(["/", "/pricing"]);
	});

	test("blank: a minimal page", async () => {
		await code.scaffold(dir, "blank", "Portfolio");
		const files = (await code.listFiles(dir)).files.map((f) => f.path);
		expect(files.sort()).toEqual(COMMON);
		expect(await readFile(path.join(dir, "app/page.tsx"), "utf8")).toContain('const name = "Portfolio";');
		expect(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")).name).toBe("portfolio");
	});

	test("dashboard: the app shell, its screens, seed data and store, with the name substituted", async () => {
		await code.scaffold(dir, "dashboard", 'Ops "HQ"');
		const files = (await code.listFiles(dir)).files.map((f) => f.path);
		for (const file of [
			...COMMON,
			"components/app-shell.tsx",
			"components/revenue-chart.tsx",
			"lib/data.ts",
			"lib/store.ts",
			"lib/data/customers.json",
			"lib/data/orders.json",
		]) {
			expect(files).toContain(file);
		}
		expect((await code.listPages(dir)).pages.map((p) => p.route)).toEqual(["/", "/customers", "/customers/[id]", "/orders", "/settings"]);
		expect(await readFile(path.join(dir, "lib/app.ts"), "utf8")).toContain('name: "Ops \\"HQ\\"",');
		expect(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")).name).toBe("ops-hq");
		const customers: { id: string }[] = JSON.parse(await readFile(path.join(dir, "lib/data/customers.json"), "utf8"));
		expect(customers.length).toBeGreaterThan(8);
		expect(await readFile(path.join(dir, "next.config.ts"), "utf8")).toContain("devIndicators: false");
	});

	test("crm: pipeline, deals, contacts and settings", async () => {
		await code.scaffold(dir, "crm", "Sales");
		const files = (await code.listFiles(dir)).files.map((f) => f.path);
		for (const file of [...COMMON, "components/pipeline-board.tsx", "lib/data.ts", "lib/store.ts", "lib/data/deals.json"]) {
			expect(files).toContain(file);
		}
		expect((await code.listPages(dir)).pages.map((p) => p.route)).toEqual(["/", "/contacts", "/contacts/[id]", "/deals/[id]", "/settings"]);
		expect(await readFile(path.join(dir, "README.md"), "utf8")).toStartWith("# Sales\n");
	});

	test("only into an empty folder", async () => {
		await writeFile(path.join(dir, "keep.txt"), "mine");
		const err = await code.scaffold(dir, "blank", "x").catch((e: unknown) => e);
		expect(err).toBeInstanceOf(CodeProjectError);
		expect(await readFile(path.join(dir, "keep.txt"), "utf8")).toBe("mine");
	});

	test("package names are npm-safe", () => {
		expect(packageName("My Site!")).toBe("my-site");
		expect(packageName("日本")).toBe("website");
	});
});
