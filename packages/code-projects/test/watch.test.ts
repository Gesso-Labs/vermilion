import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects, type ProjectChange, type ProjectWatcher } from "../src/index.ts";
import { createWriteLog, relevantPath, WRITE_CLAIM_MS } from "../src/watch.ts";

const code = createCodeProjects({ batchMs: 100 });

/** The changes a watcher reported, taken one at a time in order (waiting for the next one when needed). */
interface Recorder {
	listener(change: ProjectChange): void;
	next(): Promise<ProjectChange>;
}

function recorder(): Recorder {
	const seen: ProjectChange[] = [];
	let taken = 0;
	let wake: (() => void) | null = null;
	return {
		listener(change: ProjectChange) {
			seen.push(change);
			wake?.();
		},
		async next(): Promise<ProjectChange> {
			while (taken >= seen.length) {
				const { promise, resolve } = Promise.withResolvers<void>();
				wake = resolve;
				await promise;
			}
			const change = seen[taken++];
			if (!change) throw new Error("No change");
			return change;
		},
	};
}

describe("project watcher", () => {
	let dir: string;
	let watcher: ProjectWatcher | null = null;
	let changes: Recorder;

	const put = async (file: string, content = "x") => {
		await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
		await writeFile(path.join(dir, file), content);
	};

	async function start(): Promise<void> {
		changes = recorder();
		watcher = code.watch(dir, changes.listener);
		await watcher.ready;
	}

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-watch-"));
		await put("package.json", "{}");
		await put("app/page.tsx", "export default function Home() { return null; }");
	});
	afterEach(async () => {
		watcher?.close();
		watcher = null;
		await rm(dir, { recursive: true, force: true });
	});

	test("batches changes and tells added, changed and removed files apart", async () => {
		await start();
		await put("components/Hero.tsx");
		await put("components/Footer.tsx");
		expect(await changes.next()).toEqual({
			kind: "files",
			added: ["components/Footer.tsx", "components/Hero.tsx"],
			changed: [],
			removed: [],
			by: "external",
		});

		await put("components/Hero.tsx", "changed");
		await unlink(path.join(dir, "components/Footer.tsx"));
		expect(await changes.next()).toEqual({
			kind: "files",
			added: [],
			changed: ["components/Hero.tsx"],
			removed: ["components/Footer.tsx"],
			by: "external",
		});
	});

	test("reports the files of a folder that appears or disappears, not the folder", async () => {
		await start();
		await put("lib/deep/data.ts");
		await put("lib/site.ts");
		expect(await changes.next()).toMatchObject({ kind: "files", added: ["lib/deep/data.ts", "lib/site.ts"], removed: [] });

		await rm(path.join(dir, "lib"), { recursive: true });
		expect(await changes.next()).toMatchObject({ kind: "files", added: [], removed: ["lib/deep/data.ts", "lib/site.ts"] });
	});

	test("ignores dependencies, build output, Vermilion's files and editors' temp files", async () => {
		await start();
		await put("node_modules/pkg/index.js");
		await put(".next/server/app.js");
		await put(".vermilion/dev.json");
		await put(".git/HEAD");
		await put("project.json", "{}");
		await put(".project.json.1234.tmp", "{}");
		await put("app/page.tsx~");
		await put("app/.#page.tsx");
		await put("app/.page.tsx.swp");
		await put("README.md");
		expect(await changes.next()).toEqual({ kind: "files", added: ["README.md"], changed: [], removed: [], by: "external" });
	});

	test("attributes writes to the agent, the user or no one known", async () => {
		await start();
		await code.writeFile(dir, { path: "app/agent.tsx", content: "a", baseUpdatedAt: null }, "agent");
		expect(await changes.next()).toMatchObject({ kind: "files", added: ["app/agent.tsx"], by: "agent" });

		await code.writeFile(dir, { path: "app/agent.tsx", content: "b", baseUpdatedAt: null }, "user");
		expect(await changes.next()).toMatchObject({ kind: "files", changed: ["app/agent.tsx"], by: "user" });

		// In one batch: the agent's write and one made on disk are reported apart.
		await code.writeFile(dir, { path: "lib/one.ts", content: "1", baseUpdatedAt: null }, "agent");
		await put("lib/two.ts");
		const batch = [await changes.next(), await changes.next()];
		expect(batch).toContainEqual({ kind: "files", added: ["lib/one.ts"], changed: [], removed: [], by: "agent" });
		expect(batch).toContainEqual({ kind: "files", added: ["lib/two.ts"], changed: [], removed: [], by: "external" });

		await code.deleteFile(dir, "lib/one.ts", "agent");
		expect(await changes.next()).toMatchObject({ kind: "files", removed: ["lib/one.ts"], by: "agent" });

		const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
		await code.saveMedia(dir, "Hero.png", png, "image/png", "user");
		expect(await changes.next()).toMatchObject({ kind: "files", added: ["public/images/hero.png"], by: "user" });
	});

	test("reports the routes only when they change", async () => {
		await start();
		await put("app/about/page.tsx");
		expect(await changes.next()).toMatchObject({ kind: "files", added: ["app/about/page.tsx"] });
		expect(await changes.next()).toEqual({
			kind: "pages",
			pages: [
				{ route: "/", file: "app/page.tsx" },
				{ route: "/about", file: "app/about/page.tsx" },
			],
		});

		// Editing a page keeps the routes: the next change is the next file change, not a pages change.
		await put("app/page.tsx", "export default function Home() { return 1; }");
		expect(await changes.next()).toMatchObject({ kind: "files", changed: ["app/page.tsx"] });
		await put("app/globals.css");
		expect(await changes.next()).toMatchObject({ kind: "files", added: ["app/globals.css"] });
		await rm(path.join(dir, "app/about"), { recursive: true });
		expect(await changes.next()).toMatchObject({ kind: "files", removed: ["app/about/page.tsx"] });
		expect(await changes.next()).toEqual({ kind: "pages", pages: [{ route: "/", file: "app/page.tsx" }] });
	});

	test("starts with the dev server's and the compiler's state", async () => {
		await start();
		expect(watcher?.current()).toEqual([
			{ kind: "dev", state: "stopped", url: null, error: null },
			{ kind: "compile", state: "ok", message: null, file: null, line: null },
		]);
	});
});

describe("write log", () => {
	test("a recorded write claims the file's changes for a while", () => {
		let now = 1000;
		const log = createWriteLog(() => now);
		const dir = path.resolve("project");
		log.record(dir, "app/page.tsx", "agent");
		expect(log.authorOf(dir, "app\\page.tsx")).toBe("agent");
		expect(log.authorOf(dir, "./app/page.tsx")).toBe("agent");
		expect(log.authorOf(dir, "app/other.tsx")).toBe("external");
		now += WRITE_CLAIM_MS + 1;
		expect(log.authorOf(dir, "app/page.tsx")).toBe("external");
	});
});

describe("relevantPath", () => {
	test("normalises separators and drops what can't matter", () => {
		expect(relevantPath("app\\about\\page.tsx")).toBe("app/about/page.tsx");
		expect(relevantPath("src/node_modules/x.js")).toBeNull();
		expect(relevantPath("thumbnail.png")).toBeNull();
		expect(relevantPath("public/thumbnail.png")).toBe("public/thumbnail.png");
		expect(relevantPath("4913")).toBeNull();
	});
});
