import { afterAll, describe, expect, test } from "bun:test";
import { CodePathError, CodeProjectError, type CodeProjects, ConflictError } from "@design-studio/code-projects";
import type { ToolOutput } from "@design-studio/protocol";
import type { Renderer, ScreenshotOptions } from "@design-studio/renderer";
import type { DevServer, Project } from "@design-studio/workspace";
import sharp from "sharp";
import { CODE_TOOLS, DESIGN_TOOLS } from "../src/index.ts";
import { createToolExecutor, DESIGN_NEEDS_CANVAS, NO_WEBSITE, type OpenProject } from "../src/server/index.ts";

const DIR = "/projects/site";

function project(type: Project["type"]): Project {
	return {
		id: "site",
		workspaceId: "ws",
		name: "Site",
		type,
		size: null,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		openedAt: null,
		thumbnailVersion: 0,
	};
}

const unused = async (): Promise<never> => {
	throw new Error("Not used by these tests.");
};

/** In-memory files behind the CodeProjects interface; paths with `..` fail like the real one. */
function fakeCode(initial: Record<string, string>, devUrl = "http://127.0.0.1:4599") {
	const files = new Map(Object.entries(initial));
	let clock = 0;
	const stamps = new Map<string, string>();
	const stamp = (path: string) => {
		const at = new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
		stamps.set(path, at);
		return at;
	};
	for (const path of files.keys()) stamp(path);
	const check = (path: string) => {
		if (path.split("/").includes("..")) throw new CodePathError(`"${path}" is outside the project.`);
	};
	const writes: { path: string; baseUpdatedAt: string | null }[] = [];
	let server: DevServer = { state: "running", url: devUrl, error: null, log: [] };
	const code: CodeProjects = {
		scaffold: async () => {},
		listFiles: async () => ({ files: [...files].map(([path, content]) => ({ path, size: content.length, text: !path.endsWith(".png") })) }),
		readFile: async (_dir, path) => {
			check(path);
			const content = files.get(path);
			if (content === undefined) throw new CodeProjectError("not_found", `${path} doesn't exist.`);
			return { path, content, updatedAt: stamps.get(path) ?? "" };
		},
		writeFile: async (_dir, write) => {
			check(write.path);
			writes.push({ path: write.path, baseUpdatedAt: write.baseUpdatedAt });
			if (write.baseUpdatedAt !== null && write.baseUpdatedAt !== stamps.get(write.path)) throw new ConflictError("stale");
			files.set(write.path, write.content);
			return { path: write.path, content: write.content, updatedAt: stamp(write.path) };
		},
		deleteFile: async (_dir, path) => {
			check(path);
			if (!files.delete(path)) throw new CodeProjectError("not_found", `${path} doesn't exist.`);
		},
		listPages: async () => ({
			pages: [...files.keys()]
				.filter((p) => /^app\/(.*\/)?page\.tsx$/.test(p))
				.map((file) => ({ route: `/${file.slice(4, -"page.tsx".length).replace(/\/$/, "")}`, file })),
		}),
		listFlow: async () => ({ screens: [], links: [] }),
		// Media and packages run against real folders in media-tools.test.ts.
		listMedia: unused,
		saveMedia: unused,
		rawFile: unused,
		saveAttachments: unused,
		readAttachment: unused,
		addPackages: unused,
		dev: {
			status: () => server,
			start: async () => server,
			stop: async () => server,
			ensure: async () => {
				if (server.state !== "running" || !server.url) throw new Error(`The dev server failed: ${server.error}`);
				return server.url;
			},
			stopAll: async () => {},
			subscribe: () => () => {},
		},
	};
	return { code, files, writes, setServer: (s: DevServer) => (server = s) };
}

const WIDE_PNG = await sharp({ create: { width: 2880, height: 1800, channels: 3, background: "#336699" } })
	.png()
	.toBuffer();

function fakeRenderer() {
	const calls: { url: string; options: ScreenshotOptions }[] = [];
	const renderer: Renderer = {
		screenshot: async (url, options) => {
			calls.push({ url, options });
			return {
				png: new Uint8Array(WIDE_PNG),
				status: options.width < 600 ? 500 : 200,
				consoleErrors: options.width < 600 ? ["Hydration failed\nstack"] : [],
			};
		},
		close: async () => {},
	};
	return { renderer, calls };
}

function setup(type: Project["type"] | null, files: Record<string, string> = {}, devUrl?: string) {
	const fake = fakeCode(files, devUrl);
	const { renderer, calls } = fakeRenderer();
	const studio: string[] = [];
	const changed: OpenProject[] = [];
	const open: OpenProject | null = type ? { project: project(type), dir: DIR } : null;
	const execute = createToolExecutor({
		callStudio: async (name) => {
			studio.push(name);
			return { text: `studio ran ${name}` };
		},
		openProject: async () => open,
		code: fake.code,
		renderer,
		onFilesChanged: (o) => changed.push(o),
	});
	const run = (name: string, args: unknown = {}): Promise<ToolOutput> => execute(name, args, undefined);
	return { ...fake, run, studio, changed, shots: calls };
}

const PAGE = `export default function Page() {\n\treturn (\n\t\t<main>\n\t\t\t<h1>Hello</h1>\n\t\t\t<p>Hello</p>\n\t\t</main>\n\t);\n}\n`;

describe("CODE_TOOLS", () => {
	test("are named, described and distinct from the design tools", () => {
		const names = CODE_TOOLS.map((t) => t.name);
		expect(names).toEqual([
			"code_list_files",
			"code_read_file",
			"code_write_file",
			"code_edit_file",
			"code_delete_file",
			"site_pages",
			"site_screenshot",
			"site_check",
			"code_add_media",
			"code_list_media",
			"code_add_package",
			"skill_list",
			"skill_read",
			"skill_add",
		]);
		expect(names.filter((n) => DESIGN_TOOLS.some((d) => d.name === n))).toEqual([]);
	});
});

describe("project routing", () => {
	test("code tools need an open website or web app project", async () => {
		for (const type of [null, "canvas"] as const) {
			const { run, writes } = setup(type, { "app/page.tsx": PAGE });
			await expect(run("code_read_file", { path: "app/page.tsx" })).rejects.toThrow(NO_WEBSITE);
			await expect(run("code_write_file", { path: "a.ts", content: "" })).rejects.toThrow(NO_WEBSITE);
			expect(writes).toEqual([]);
		}
	});

	test("code tools work on web app projects like on websites", async () => {
		const { run, writes, changed } = setup("app", { "app/page.tsx": PAGE });
		expect((await run("code_read_file", { path: "app/page.tsx" })).text).toContain("<h1>Hello</h1>");
		await run("code_write_file", { path: "app/orders/page.tsx", content: PAGE });
		expect(writes.map((w) => w.path)).toEqual(["app/orders/page.tsx"]);
		expect(changed.map((o) => o.project.type)).toEqual(["app"]);
		expect((await run("site_pages")).text).toContain("/orders");
	});

	test("design tools on a code project fail with a pointer to the code tools", async () => {
		for (const type of ["website", "app"] as const) {
			const { run, studio } = setup(type);
			await expect(run("design_read")).rejects.toThrow(DESIGN_NEEDS_CANVAS);
			expect(studio).toEqual([]);
		}
	});

	test("design tools still reach the studio on a canvas project or when no project was announced", async () => {
		for (const type of ["canvas", null] as const) {
			const { run, studio } = setup(type);
			expect((await run("design_read", { include_html: false })).text).toBe("studio ran design_read");
			expect(studio).toEqual(["design_read"]);
		}
	});

	test("invalid arguments and unknown tools are reported", async () => {
		const { run } = setup("website");
		await expect(run("code_read_file", { path: "" })).rejects.toThrow("Invalid arguments for code_read_file: path:");
		await expect(run("code_shell", {})).rejects.toThrow('Unknown tool "code_shell".');
	});
});

describe("code_read_file", () => {
	const long = `${Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\r\n")}\r\n`;

	test("numbers the lines of a window and says how to read on", async () => {
		const { run } = setup("website", { "notes.txt": long });
		expect((await run("code_read_file", { path: "notes.txt", offset: 9, limit: 2 })).text).toBe(
			"notes.txt: lines 9–10 of 12\n 9\tline 9\n10\tline 10\n… 2 more lines: read on with offset 11.",
		);
		expect((await run("code_read_file", { path: "notes.txt", offset: 11 })).text).toBe(
			"notes.txt: lines 11–12 of 12\n11\tline 11\n12\tline 12",
		);
	});

	test("rejects an offset past the end", async () => {
		const { run } = setup("website", { "notes.txt": long });
		await expect(run("code_read_file", { path: "notes.txt", offset: 13 })).rejects.toThrow("notes.txt has only 12 lines");
	});

	test("surfaces path and missing-file errors", async () => {
		const { run } = setup("website", {});
		await expect(run("code_read_file", { path: "../secrets.txt" })).rejects.toThrow('"../secrets.txt" is outside the project.');
		await expect(run("code_read_file", { path: "app/missing.tsx" })).rejects.toThrow("app/missing.tsx doesn't exist.");
		await expect(run("code_write_file", { path: "../x.ts", content: "" })).rejects.toThrow("outside the project");
	});
});

describe("code_edit_file", () => {
	test("replaces a unique string, based on the version it read, and shows the result", async () => {
		const { run, files, writes, changed } = setup("website", { "app/page.tsx": PAGE });
		const out = await run("code_edit_file", { path: "app/page.tsx", old_string: "<h1>Hello</h1>", new_string: "<h1>Welcome</h1>" });
		expect(files.get("app/page.tsx")).toBe(PAGE.replace("<h1>Hello</h1>", "<h1>Welcome</h1>"));
		expect(out.text).toStartWith("Edited app/page.tsx: replaced 1 occurrence.\n");
		expect(out.text).toContain("4\t\t\t\t<h1>Welcome</h1>");
		expect(writes).toEqual([{ path: "app/page.tsx", baseUpdatedAt: "2026-01-01T00:00:00.000Z" }]);
		expect(changed.map((o) => o.project.id)).toEqual(["site"]);
	});

	test("fails without writing when the text isn't found or is ambiguous", async () => {
		const { run, files, writes, changed } = setup("website", { "app/page.tsx": PAGE });
		await expect(run("code_edit_file", { path: "app/page.tsx", old_string: "<h2>", new_string: "<h3>" })).rejects.toThrow(
			"old_string wasn't found in app/page.tsx",
		);
		await expect(run("code_edit_file", { path: "app/page.tsx", old_string: "Hello", new_string: "Hi" })).rejects.toThrow(
			"old_string appears 2 times in app/page.tsx",
		);
		await expect(run("code_edit_file", { path: "app/page.tsx", old_string: "Hello", new_string: "Hello" })).rejects.toThrow("identical");
		expect(files.get("app/page.tsx")).toBe(PAGE);
		expect(writes).toEqual([]);
		expect(changed).toEqual([]);
	});

	test("replace_all replaces every occurrence", async () => {
		const { run, files } = setup("website", { "app/page.tsx": PAGE });
		const out = await run("code_edit_file", { path: "app/page.tsx", old_string: "Hello", new_string: "Hi", replace_all: true });
		expect(out.text).toStartWith("Edited app/page.tsx: replaced 2 occurrences.");
		expect(files.get("app/page.tsx")).toBe(PAGE.replaceAll("Hello", "Hi"));
	});

	test("matches multi-line text in files with Windows line breaks", async () => {
		const crlf = PAGE.replaceAll("\n", "\r\n");
		const { run, files } = setup("website", { "app/page.tsx": crlf });
		await run("code_edit_file", { path: "app/page.tsx", old_string: "<h1>Hello</h1>\n\t\t\t<p>", new_string: "<h1>Hi</h1>\n\t\t\t<p>" });
		expect(files.get("app/page.tsx")).toBe(crlf.replace("<h1>Hello</h1>", "<h1>Hi</h1>"));
	});

	test("missing files and stale writes surface as errors", async () => {
		const { run, code } = setup("website", { "app/page.tsx": PAGE });
		await expect(run("code_edit_file", { path: "app/nope.tsx", old_string: "a", new_string: "b" })).rejects.toThrow("doesn't exist");
		const readFile = code.readFile;
		// The user saves between the agent's read and write.
		code.readFile = async (dir, path) => ({ ...(await readFile(dir, path)), updatedAt: "2025-01-01T00:00:00.000Z" });
		await expect(run("code_edit_file", { path: "app/page.tsx", old_string: "<p>", new_string: "<p >" })).rejects.toThrow("stale");
	});

	test("parallel edits of one file all apply, each on what the previous one wrote", async () => {
		const { run, files, writes } = setup("website", { "app/page.tsx": PAGE, "app/other.tsx": PAGE });
		const outs = await Promise.all([
			run("code_edit_file", { path: "app/page.tsx", old_string: "<h1>Hello</h1>", new_string: "<h1>One</h1>" }),
			run("code_edit_file", { path: "app/page.tsx", old_string: "<p>Hello</p>", new_string: "<p>Two</p>" }),
			run("code_edit_file", { path: "app/page.tsx", old_string: "<main>", new_string: '<main id="three">' }),
			run("code_edit_file", { path: "app/other.tsx", old_string: "<h1>Hello</h1>", new_string: "<h1>Other</h1>" }),
		]);
		expect(outs.map((o) => o.text.split("\n")[0])).toEqual([
			"Edited app/page.tsx: replaced 1 occurrence.",
			"Edited app/page.tsx: replaced 1 occurrence.",
			"Edited app/page.tsx: replaced 1 occurrence.",
			"Edited app/other.tsx: replaced 1 occurrence.",
		]);
		expect(files.get("app/page.tsx")).toBe(
			PAGE.replace("<h1>Hello</h1>", "<h1>One</h1>").replace("<p>Hello</p>", "<p>Two</p>").replace("<main>", '<main id="three">'),
		);
		expect(files.get("app/other.tsx")).toBe(PAGE.replace("<h1>Hello</h1>", "<h1>Other</h1>"));
		// Each edit was checked against the version the previous one left.
		expect(new Set(writes.filter((w) => w.path === "app/page.tsx").map((w) => w.baseUpdatedAt)).size).toBe(3);
	});
});

describe("files and pages", () => {
	test("lists files as a tree, writes, deletes and lists routes", async () => {
		const { run, files, changed } = setup("website", { "app/page.tsx": PAGE, "app/pricing/page.tsx": PAGE, "public/logo.png": "png" });
		expect((await run("code_list_files")).text).toBe(
			["3 files:", "app/", "  page.tsx (102 B)", "  pricing/", "    page.tsx (102 B)", "public/", "  logo.png (3 B, binary)"].join("\n"),
		);
		expect((await run("code_write_file", { path: "components/Hero.tsx", content: "a\nb\n" })).text).toBe(
			"Wrote components/Hero.tsx (2 lines).",
		);
		expect(files.get("components/Hero.tsx")).toBe("a\nb\n");
		expect((await run("code_delete_file", { path: "app/pricing/page.tsx" })).text).toBe("Deleted app/pricing/page.tsx.");
		expect(changed).toHaveLength(2);
		expect((await run("site_pages")).text).toBe("/  app/page.tsx");
	});
});

describe("site_screenshot", () => {
	test("renders each width, returns JPEGs at most 1600px with status and console errors", async () => {
		const { run, shots } = setup("website", { "app/page.tsx": PAGE });
		const out = await run("site_screenshot", { route: "/pricing?plan=pro" });
		expect(shots.map((s) => [s.url, s.options.width, s.options.fullPage])).toEqual([
			["http://127.0.0.1:4599/pricing?plan=pro", 1440, false],
			["http://127.0.0.1:4599/pricing?plan=pro", 390, false],
		]);
		expect(out.text).toContain("- 1440px: HTTP 200, no console errors");
		expect(out.text).toContain("- 390px: HTTP 500, console errors:\n    Hydration failed");
		expect(out.images).toHaveLength(2);
		for (const image of out.images ?? []) {
			expect(image.mimeType).toBe("image/jpeg");
			const meta = await sharp(Buffer.from(image.data, "base64")).metadata();
			expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1600, 1000]);
		}
	});

	test("stays on the project's dev server and reports a failed dev server", async () => {
		const { run, setServer, shots } = setup("website");
		await expect(run("site_screenshot", { route: "//evil.example/" })).rejects.toThrow("isn't a route of this website");
		setServer({ state: "failed", url: null, error: "Module not found: x", log: [] });
		await expect(run("site_screenshot", {})).rejects.toThrow("The dev server failed: Module not found: x");
		expect(shots).toEqual([]);
	});
});

describe("site_check", () => {
	const server = Bun.serve({ port: 0, fetch: (req) => new Response("", { status: new URL(req.url).pathname === "/" ? 200 : 500 }) });
	afterAll(() => server.stop(true));

	test("reports TypeScript, each static route's status and recent dev server errors", async () => {
		const { run, setServer } = setup(
			"website",
			{ "app/page.tsx": PAGE, "app/pricing/page.tsx": PAGE, "app/blog/[slug]/page.tsx": PAGE },
			server.url.origin,
		);
		setServer({ state: "running", url: server.url.origin, error: null, log: ["✓ Ready in 2s", " ⨯ Error: boom", "GET / 200"] });
		const text = (await run("site_check")).text;
		expect(text).toContain("TypeScript: not installed in the project");
		expect(text).toContain("Pages:\n/: HTTP 200\n/pricing: HTTP 500\n\n");
		expect(text).not.toContain("/blog");
		expect(text).toContain("Recent dev server errors (newest last; some may be fixed already):\n ⨯ Error: boom");
	});
});
