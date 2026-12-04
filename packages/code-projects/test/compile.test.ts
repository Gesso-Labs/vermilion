import { describe, expect, test } from "bun:test";
import path from "node:path";
import {
	COMPILE_OK,
	COMPILE_PENDING,
	type CompileStatus,
	type CompileTracker,
	createCompileTracker,
	parseLocation,
} from "../src/compile.ts";

/** The project folder of the recorded run; absolute paths in its output are rebuilt for this platform. */
const ROOT = path.resolve("next-capture");
const inRoot = (...parts: string[]) => path.join(ROOT, ...parts);

/**
 * Output of a real `bun x next dev` (Next.js 16.5.0, Turbopack) on the "blank" template, recorded once while the
 * page was edited, broken in several ways and fixed again, with requests in between (stdout and stderr merged in the
 * order they arrived).
 */
const RECORDED = {
	startup: [
		"▲ Next.js 16.5.0 (Turbopack)",
		"- Local:         http://127.0.0.1:4421",
		"- Network:       http://127.0.0.1:4421",
		"✓ Ready in 610ms",
		"✓ Running next.config.ts took 97ms",
		"",
		"✓ Generated AGENTS.md for AI agents. Set `agentRules: false` in next.config to disable.",
		"✓ Generated upgrade instructions in AGENTS.md. Set `experimental.agentUpgrade: false` in next.config to disable.",
		" GET / 200 in 488ms (next.js: 352ms, application-code: 136ms)",
	],
	edit: ["✓ Compiled in 32ms", " GET / 200 in 36ms (next.js: 1.9ms, application-code: 34ms)"],
	syntaxError: [
		"⨯ ./app/page.tsx:14:1",
		"Error: Unexpected token. Did you mean `{'}'}` or `&rbrace;`?",
		"  12 |     <p>broken</main>",
		"  13 |   );",
		"> 14 | }",
		"     | ^",
		"  15 |",
		"",
		"Parsing ecmascript source code failed",
		"",
		"",
		" GET / 500 in 3.4s (next.js: 3.2s, application-code: 228ms)",
	],
	fixed: ["✓ Compiled in 48ms", " GET / 200 in 60ms (next.js: 4ms, application-code: 56ms)"],
	missingModule: [1, 2, 3].flatMap(() => [
		"⨯ ./app/page.tsx:1:1",
		"Error: Module not found: Can't resolve '../components/Nope'",
		'> 1 | import { X } from "../components/Nope";',
		"    | ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^",
		'  2 | const name = "capture";',
		"  3 |",
		"  4 | export default function Home() {",
		"",
		"",
		"",
		"https://nextjs.org/docs/messages/module-not-found",
		"",
		"",
	]),
	runtimeError: [
		"✓ Compiled in 32ms",
		"⨯ Error: boom from page",
		"    at Home (app\\page.tsx:4:9)",
		"  2 |",
		"  3 | export default function Home() {",
		'> 4 |   throw new Error("boom from page");',
		"    |         ^",
		"  5 |   return (",
		'  6 |     <main className="grid min-h-dvh place-items-center px-6">',
		'  7 |       <div className="max-w-md text-center"> {',
		"  digest: '2234328817'",
		"}",
		" GET / 500 in 126ms (next.js: 7ms, application-code: 119ms)",
	],
	cssError: [
		"Error: Cannot apply unknown utility class `nonexistent-class`",
		`    [at onInvalidCandidate (${inRoot("node_modules", "tailwindcss", "dist", "lib.js")}:21:1867)]`,
		`    [at Re (${inRoot("node_modules", "tailwindcss", "dist", "lib.js")}:16:40671)]`,
		`    [at async R (${inRoot("node_modules", "@tailwindcss", "postcss", "dist", "index.js")}:10:4305)]`,
		"⨯ ./app/globals.css",
		"Error: Error evaluating Node.js code",
		`CssSyntaxError: tailwindcss: ${inRoot("app", "globals.css")}:1:1: Cannot apply unknown utility class \`nonexistent-class\``,
		"    [at Input.error (turbopack:///[project]/node_modules/postcss/lib/input.js:135:16)]",
		"    [at async run (turbopack:///[turbopack-node]/child_process/evaluate.ts:89:23)]",
		"",
		"Import trace:",
		"  Client Component Browser:",
		"    ./app/globals.css [Client Component Browser]",
		"    ./app/layout.tsx [Server Component]",
		"",
		" GET / 500 in 52ms (next.js: 17ms, application-code: 35ms)",
	],
	cssFixed: ["✓ Compiled in 325ms", " GET / 200 in 97ms (next.js: 4ms, application-code: 93ms)"],
	notFound: [" GET /missing 404 in 448ms (next.js: 375ms, application-code: 73ms)"],
};

/** Feeds lines and returns every status change the tracker reported. */
function feedAll(tracker: CompileTracker, lines: readonly string[]): CompileStatus[] {
	return lines.flatMap((line) => tracker.feed(line) ?? []);
}

describe("compile state from next dev output", () => {
	test("a recorded editing session", () => {
		const tracker = createCompileTracker(ROOT);
		expect(feedAll(tracker, RECORDED.startup)).toEqual([]);
		expect(tracker.current()).toEqual(COMPILE_OK);

		// A source change was seen ("compiling"); the rebuild ends it.
		tracker.set(COMPILE_PENDING);
		expect(feedAll(tracker, RECORDED.edit)).toEqual([COMPILE_OK]);

		feedAll(tracker, RECORDED.syntaxError);
		expect(tracker.current()).toEqual({
			state: "error",
			message: "Unexpected token. Did you mean `{'}'}` or `&rbrace;`?",
			file: "app/page.tsx",
			line: 14,
		});
		expect(feedAll(tracker, RECORDED.fixed)).toEqual([COMPILE_OK]);

		// The same error printed three times is one error.
		const missing = feedAll(tracker, RECORDED.missingModule);
		expect(missing.at(-1)).toEqual({
			state: "error",
			message: "Module not found: Can't resolve '../components/Nope'",
			file: "app/page.tsx",
			line: 1,
		});
		expect(missing.filter((s) => s.message !== null)).toHaveLength(1);
		feedAll(tracker, RECORDED.fixed);

		// A render error after a good build: the stack frame gives the location.
		feedAll(tracker, RECORDED.runtimeError);
		expect(tracker.current()).toEqual({ state: "error", message: "boom from page", file: "app/page.tsx", line: 4 });
		feedAll(tracker, RECORDED.fixed);

		// The first error wins; the stylesheet named later fills in where it is; dependencies' frames don't count.
		feedAll(tracker, RECORDED.cssError);
		expect(tracker.current()).toEqual({
			state: "error",
			message: "Cannot apply unknown utility class `nonexistent-class`",
			file: "app/globals.css",
			line: null,
		});
		expect(feedAll(tracker, RECORDED.cssFixed)).toEqual([COMPILE_OK]);
		expect(feedAll(tracker, RECORDED.notFound)).toEqual([]);
	});

	test("webpack's compile lines, and requests answered after a rebuild", () => {
		const tracker = createCompileTracker(ROOT);
		expect(tracker.feed(" ○ Compiling / ...")).toEqual(COMPILE_PENDING);
		expect(tracker.feed(" GET / 200 in 2.1s")).toEqual(COMPILE_OK);
		tracker.feed(" ○ Compiling /about ...");
		expect(tracker.feed(" ✓ Compiled /about in 812ms")).toEqual(COMPILE_OK);
		tracker.feed("Failed to compile");
		expect(tracker.current()).toMatchObject({ state: "error", message: "Failed to compile" });
		// A request doesn't clear an error: only a rebuild does.
		expect(tracker.feed(" GET /about 200 in 40ms")).toBeNull();
		expect(tracker.feed(" ✓ Compiled in 50ms")).toEqual(COMPILE_OK);
	});

	test("errors Next forwards from a connected browser", () => {
		const tracker = createCompileTracker(ROOT);
		feedAll(tracker, [
			"[browser] ./app/page.tsx:23:7",
			"[browser] Error: Expression expected",
			"[browser]   21 |       <h1>",
			"[browser] > 23 |       {",
			"[browser] Parsing ecmascript source code failed",
		]);
		expect(tracker.current()).toEqual({ state: "error", message: "Expression expected", file: "app/page.tsx", line: 23 });

		// Without the prefix too; a location line that no error follows is forgotten.
		const plain = createCompileTracker(ROOT);
		feedAll(plain, ["./app/page.tsx:3:1", "✓ Compiled in 20ms", "Error: Expression expected"]);
		expect(plain.current()).toEqual({ state: "error", message: "Expression expected", file: null, line: null });
	});

	test("an error line while compiling is the error", () => {
		const tracker = createCompileTracker(null);
		tracker.set(COMPILE_PENDING);
		expect(tracker.feed("Module not found: Can't resolve 'framer-motion'")).toEqual({
			state: "error",
			message: "Module not found: Can't resolve 'framer-motion'",
			file: null,
			line: null,
		});
	});
});

describe("parseLocation", () => {
	test("error headers, stack frames and absolute paths inside the project", () => {
		expect(parseLocation("⨯ ./app/page.tsx:14:1", null)).toEqual({ file: "app/page.tsx", line: 14 });
		expect(parseLocation("⨯ ./app/globals.css", null)).toEqual({ file: "app/globals.css", line: null });
		expect(parseLocation("    at Home (app\\page.tsx:4:9)", null)).toEqual({ file: "app/page.tsx", line: 4 });
		expect(parseLocation("    at ./components/Hero.tsx:12:3", null)).toEqual({ file: "components/Hero.tsx", line: 12 });
		expect(parseLocation(`Error in ${inRoot("components", "Hero.tsx")}:7:2: oops`, ROOT)).toEqual({
			file: "components/Hero.tsx",
			line: 7,
		});
	});

	test("ignores dependencies, Next's own files and paths merely mentioned", () => {
		expect(parseLocation(`    at x (${inRoot("node_modules", "next", "dist", "a.js")}:1:2)`, ROOT)).toBeNull();
		expect(parseLocation("    [at run (turbopack:///[turbopack-node]/child_process/evaluate.ts:89:23)]", ROOT)).toBeNull();
		expect(parseLocation("    at x (/elsewhere/lib.js:1:2)", ROOT)).toBeNull();
		expect(parseLocation("Error: Module not found: Can't resolve './styles.css'", ROOT)).toBeNull();
		expect(parseLocation("    at x (../outside.ts:1:2)", ROOT)).toBeNull();
	});
});
