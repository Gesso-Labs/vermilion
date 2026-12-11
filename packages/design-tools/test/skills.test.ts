import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "@design-studio/code-projects";
import type { Renderer } from "@design-studio/renderer";
import type { Project } from "@design-studio/workspace";
import { createSkillLibrary, createToolExecutor, type OpenProject, SKILL_DEMO_FILE, SkillError } from "../src/server/index.ts";
import { parseSkillFile } from "../src/server/skills.ts";

const FAKE_ADD = path.join(import.meta.dir, "..", "..", "code-projects", "test", "fixtures", "fake-add.ts");
/** Every package install the tools ran, as the add command's arguments. */
const installs: string[][] = [];
const code = createCodeProjects({
	addCommand: (packages, dev) => {
		installs.push([...(dev ? ["--dev"] : []), ...packages]);
		return [process.execPath, FAKE_ADD, ...(dev ? ["--dev"] : []), ...packages];
	},
});
const renderer: Renderer = {
	screenshot: async () => {
		throw new Error("Not used by these tests.");
	},
	close: async () => {},
};

const temp = await mkdtemp(path.join(tmpdir(), "vermilion-skills-"));
afterAll(async () => {
	await code.dev.stopAll();
	await rm(temp, { recursive: true, force: true });
});

function skillMd(fields: Record<string, string>, body: string): string {
	const lines = Object.entries(fields).map(([k, v]) => `${k}: ${v}`);
	return `---\n${lines.join("\n")}\n---\n${body}`;
}

const MARQUEE_GUIDE = `A ticker.\n\n## How it works\nCSS.\n\n## Usage\n\`\`\`tsx\nimport { Marquee } from "@/components/motion/Marquee";\n<Marquee items={["a"]} />\n\`\`\`\n\n## Adapting it\nSpeed.`;

/** A library folder with the given skills: `{ id: { "skill.md": …, "File.tsx": … } }`. */
async function library(skills: Record<string, Record<string, string>>): Promise<string> {
	const root = await mkdtemp(path.join(temp, "lib-"));
	for (const [folder, files] of Object.entries(skills)) {
		await mkdir(path.join(root, folder), { recursive: true });
		for (const [name, content] of Object.entries(files)) await writeFile(path.join(root, folder, name), content);
	}
	return root;
}

const MARQUEE = {
	"skill.md": skillMd(
		{
			id: "marquee",
			title: "Marquee",
			summary: "A looping ticker.",
			category: "text",
			packages: '[gsap, "@gsap/react"]',
			devPackages: '["@types/three"]',
			tags: "[ticker, press]",
			prompt: "Add a marquee of press quotes.",
		},
		MARQUEE_GUIDE,
	),
	"Marquee.tsx": '"use client";\nexport function Marquee() {\n\treturn null;\n}\n',
	"useTicker.ts": "export const speed = 1;\r\n",
	[SKILL_DEMO_FILE]: 'import { Marquee } from "@/components/motion/Marquee";\nexport default function Demo() {\n\treturn <Marquee />;\n}\n',
	"notes.txt": "not code",
};
const TYPE_GUIDE = {
	"skill.md": skillMd(
		{
			id: "editorial-type",
			title: "Editorial type",
			summary: "Type scales.",
			category: "art-direction",
			prompt: "Use an editorial type scale.",
		},
		"Use big type.",
	),
};
const SCROLL = {
	"skill.md": skillMd(
		{
			id: "smooth",
			title: "Smooth",
			summary: "Lenis.",
			category: "scroll",
			packages: "[lenis]",
			target: "components/scroll",
			prompt: "Add it.",
		},
		"Smooth.\n\n## Usage\n```tsx\n<Smooth />\n```",
	),
	"Smooth.tsx": "export function Smooth() {\n\treturn null;\n}\n",
};

describe("parseSkillFile", () => {
	test("reads key: value lines, one-line lists and quoted values, and returns the body", () => {
		const parsed = parseSkillFile(
			'\uFEFF---\r\nid: a\r\ntitle: "Hi: there"\r\npackages: [gsap, "@gsap/react"]\r\ntags: []\r\n---\r\n\r\nBody\r\n',
		);
		expect(parsed).toEqual({ data: { id: "a", title: "Hi: there", packages: ["gsap", "@gsap/react"], tags: [] }, body: "Body" });
	});

	test("refuses a missing frontmatter, lines without a key and lists split over lines", () => {
		expect(() => parseSkillFile("# Title")).toThrow("must start with a frontmatter block");
		expect(() => parseSkillFile("---\njust text\n---\n")).toThrow('isn\'t "key: value"');
		expect(() => parseSkillFile("---\ntags: [a,\n  b]\n---\n")).toThrow("must close on the same line");
	});
});

describe("createSkillLibrary", () => {
	test("lists skills by category order then id, with their reference files but not the demo", async () => {
		const skills = createSkillLibrary(await library({ marquee: MARQUEE, "editorial-type": TYPE_GUIDE, smooth: SCROLL, "not a skill": {} }));
		const list = await skills.list();
		expect(list.map((s) => s.id)).toEqual(["smooth", "marquee", "editorial-type"]);
		expect(list[1]).toMatchObject({
			packages: ["gsap", "@gsap/react"],
			devPackages: ["@types/three"],
			tags: ["ticker", "press"],
			target: "components/motion",
			files: ["Marquee.tsx", "useTicker.ts"],
		});
		const marquee = await skills.get("marquee");
		expect(marquee.files.map((f) => f.path)).toEqual(["components/motion/Marquee.tsx", "components/motion/useTicker.ts"]);
		expect(marquee.files[1]?.content).toBe("export const speed = 1;\n");
		expect(marquee.demo).toContain("export default function Demo");
		expect(marquee.usage).toStartWith("```tsx\nimport { Marquee }");
		expect(marquee.usage).not.toContain("Adapting");
		expect((await skills.get("smooth")).files[0]?.path).toBe("components/scroll/Smooth.tsx");
	});

	test("an unknown id fails with a pointer to skill_list", async () => {
		const skills = createSkillLibrary(await library({ marquee: MARQUEE }));
		await expect(skills.get("nope")).rejects.toThrow(new SkillError('The library has no skill "nope". Call skill_list for the ids.'));
		await expect(skills.get("../marquee")).rejects.toThrow(SkillError);
	});

	test("refuses skills that break the format, naming the file and the problem", async () => {
		const broken = async (files: Record<string, string>, message: string) => {
			await expect(createSkillLibrary(await library({ broken: files })).list()).rejects.toThrow(message);
		};
		const base = { id: "broken", title: "Broken", summary: "x", category: "text", prompt: "Add it." };
		const usage = "## Usage\n```tsx\n<X />\n```";
		await broken({ "X.tsx": "" }, "kits/web-motion/broken has no skill.md.");
		await broken({ "skill.md": skillMd({ ...base, id: "other" }, usage), "X.tsx": "" }, 'the id "other" must be the folder\'s name');
		await broken({ "skill.md": skillMd({ ...base, summary: "x".repeat(121) }, usage), "X.tsx": "" }, "summary:");
		await broken({ "skill.md": skillMd({ ...base, colour: "red" }, usage), "X.tsx": "" }, "colour");
		await broken({ "skill.md": skillMd({ ...base, category: "sound" }, usage), "X.tsx": "" }, "category:");
		await broken({ "skill.md": skillMd({ ...base, packages: "[https://evil.test/x.tgz]" }, usage), "X.tsx": "" }, "packages.0");
		await broken({ "skill.md": skillMd({ ...base, target: "../outside" }, usage), "X.tsx": "" }, "target:");
		await broken({ "skill.md": skillMd(base, usage) }, "a text skill needs reference code");
		await broken({ "skill.md": skillMd(base, "No usage."), "X.tsx": "" }, 'add a "## Usage" section');
		await broken({ "skill.md": skillMd({ ...base, category: "art-direction" }, "Guide."), "X.tsx": "" }, "guides without code");
	});
});

describe("the library in kits/web-motion", () => {
	test("every skill loads; code skills have a demo page and a usage section, guides have neither code nor demo", async () => {
		const skills = createSkillLibrary();
		const list = await skills.list();
		expect(list.length).toBeGreaterThan(0);
		for (const meta of list) {
			const skill = await skills.get(meta.id);
			if (skill.category === "art-direction") {
				expect(skill.files).toEqual([]);
				expect(skill.demo).toBeNull();
			} else {
				expect(skill.demo).not.toBeNull();
				expect(skill.usage).toContain("@/components/motion/");
			}
		}
	});
});

function project(id: string): Project {
	return {
		id,
		workspaceId: "ws",
		name: id,
		type: "website",
		size: null,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		openedAt: null,
		thumbnailVersion: 0,
	};
}

describe("skill tools", () => {
	const root = library({ marquee: MARQUEE, "editorial-type": TYPE_GUIDE, smooth: SCROLL });
	let dir: string;
	let changed: number;
	let run: (name: string, args?: unknown) => Promise<{ text: string; details?: unknown }>;

	beforeEach(async () => {
		dir = await mkdtemp(path.join(temp, "site-"));
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site", dependencies: { next: "^16.0.0" } }));
		installs.length = 0;
		changed = 0;
		const open: OpenProject = { project: project("site"), dir };
		const execute = createToolExecutor({
			callStudio: async () => ({ text: "" }),
			openProject: async () => open,
			code,
			renderer,
			skills: createSkillLibrary(await root),
			onFilesChanged: () => changed++,
		});
		run = (name, args = {}) => execute(name, args, undefined);
	});

	test("skill_list indexes the library by category, filtered by category and by every word of a query", async () => {
		const all = await run("skill_list");
		expect(all.text).toContain(
			"## scroll\n- smooth: Lenis. [lenis]\n## text\n- marquee: A looping ticker. [gsap, @gsap/react, @types/three]\n## art-direction\n- editorial-type: Type scales. [guide, no code]",
		);
		expect((await run("skill_list", { category: "text" })).text).not.toContain("smooth");
		expect((await run("skill_list", { query: "Press TICKER" })).details).toMatchObject([{ id: "marquee" }]);
		expect((await run("skill_list", { query: "ticker lenis" })).text).toStartWith("No skill matches. The library has 3 skills");
		await expect(run("skill_list", { category: "sound" })).rejects.toThrow("Invalid arguments for skill_list: category:");
	});

	test("skill_read returns the guide and every reference file, not the demo", async () => {
		const text = (await run("skill_read", { id: "marquee" })).text;
		expect(text).toStartWith(
			"# Marquee (marquee)\nA looping ticker.\nCategory: text\nPackages: gsap, @gsap/react\nDev packages: @types/three\n",
		);
		expect(text).toContain("skill_add copies: components/motion/Marquee.tsx, components/motion/useTicker.ts");
		expect(text).toContain("## Adapting it\nSpeed.");
		expect(text).toContain('### components/motion/Marquee.tsx\n```tsx\n"use client";');
		expect(text).not.toContain("Demo");
		expect((await run("skill_read", { id: "editorial-type" })).text).toContain("A guide without code");
		await expect(run("skill_read", { id: "nope" })).rejects.toThrow('The library has no skill "nope"');
	});

	test("skill_add copies the files into the project, installs the missing packages once and returns the usage", async () => {
		const out = await run("skill_add", { id: "marquee" });
		expect(out.text).toContain("- components/motion/Marquee.tsx: added\n- components/motion/useTicker.ts: added");
		expect(out.text).toContain("Installed gsap@^1.0.0, @gsap/react@^1.0.0, @types/three@^1.0.0.");
		expect(out.text).toContain('## Usage\n```tsx\nimport { Marquee } from "@/components/motion/Marquee";');
		expect(installs).toEqual([
			["gsap", "@gsap/react"],
			["--dev", "@types/three"],
		]);
		expect(await readFile(path.join(dir, "components", "motion", "Marquee.tsx"), "utf8")).toBe(MARQUEE["Marquee.tsx"]);
		expect(await readdir(path.join(dir, "components", "motion"))).toEqual(["Marquee.tsx", "useTicker.ts"]);
		expect(changed).toBe(3);

		// Again: nothing to install, nothing to write.
		const again = await run("skill_add", { id: "marquee" });
		expect(again.text).toContain("- components/motion/Marquee.tsx: already there, unchanged");
		expect(again.text).toContain("Its packages were installed already.");
		expect(installs).toHaveLength(2);
		expect(changed).toBe(3);
	});

	test("skill_add installs only what package.json lacks and keeps the project's edited copies unless asked", async () => {
		await writeFile(path.join(dir, "package.json"), JSON.stringify({ name: "site", dependencies: { gsap: "^3.13.0" } }));
		await mkdir(path.join(dir, "components", "motion"), { recursive: true });
		await writeFile(path.join(dir, "components", "motion", "Marquee.tsx"), "// adapted by the agent\n");
		const out = await run("skill_add", { id: "marquee", files: ["Marquee.tsx"] });
		expect(installs).toEqual([["@gsap/react"], ["--dev", "@types/three"]]);
		expect(out.text).toContain("- components/motion/Marquee.tsx: kept: the project's file differs");
		expect(out.text).not.toContain("useTicker.ts");
		expect(await readFile(path.join(dir, "components", "motion", "Marquee.tsx"), "utf8")).toBe("// adapted by the agent\n");
		await run("skill_add", { id: "marquee", files: ["Marquee.tsx"], overwrite: true });
		expect(await readFile(path.join(dir, "components", "motion", "Marquee.tsx"), "utf8")).toBe(MARQUEE["Marquee.tsx"]);
	});

	test("skill_add writes only the skill's own files, inside the project, at the skill's target", async () => {
		await expect(run("skill_add", { id: "marquee", files: ["../../escape.ts"] })).rejects.toThrow(
			'marquee has no file "../../escape.ts". Its files: Marquee.tsx, useTicker.ts.',
		);
		await expect(run("skill_add", { id: "marquee", files: [SKILL_DEMO_FILE] })).rejects.toThrow("has no file");
		await expect(run("skill_add", { id: "../marquee" })).rejects.toThrow("The library has no skill");
		expect(installs).toEqual([]);
		await run("skill_add", { id: "smooth" });
		expect(await readdir(path.join(dir, "components", "scroll"))).toEqual(["Smooth.tsx"]);
		expect((await readdir(dir)).sort()).toEqual([".vermilion", "components", "node_modules", "package.json"]);
	});

	test("skill_add on a guide copies nothing; a failed install copies nothing either", async () => {
		expect((await run("skill_add", { id: "editorial-type" })).text).toContain("is a guide without code");
		await writeFile(path.join(dir, "package.json"), "{ not json");
		await expect(run("skill_add", { id: "smooth" })).rejects.toThrow(
			"Couldn't install the packages of smooth (lenis), so no file was copied",
		);
		expect(await readdir(dir)).toEqual(["package.json"]);
	});
});
