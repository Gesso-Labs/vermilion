import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createProjectFile, PROJECT_VERSION, ProjectFormatError, parseProjectFile, primaryArtboard } from "../src/index.ts";

const ARTBOARD =
	'<div id="artboard" data-name="Spring &amp; &quot;Summer&quot; Drop" style="width: 1080px; height: 1080px;"><div data-type="text">Hi</div></div>';
const designsDir = path.join(import.meta.dir, "../../../examples/designs");

describe("parseProjectFile", () => {
	test("migrates every saved version 1 showcase design", () => {
		const files = readdirSync(designsDir).filter((f) => f.endsWith(".studio.json"));
		expect(files.length).toBeGreaterThan(0);
		for (const file of files) {
			const raw = JSON.parse(readFileSync(path.join(designsDir, file), "utf8"));
			const project = parseProjectFile(raw);
			expect(project.version).toBe(PROJECT_VERSION);
			expect(primaryArtboard(project).html).toBe(raw.artboard);
			expect(project.name).not.toBe("Untitled");
		}
	});

	test("keeps the artboard name, decoding HTML entities", () => {
		const project = parseProjectFile({ app: "design-studio", version: 1, artboard: ARTBOARD });
		expect(project.name).toBe('Spring & "Summer" Drop');
	});

	test("round-trips the current format unchanged", () => {
		const file = createProjectFile(ARTBOARD, new Date("2026-01-02T03:04:05Z"));
		expect(parseProjectFile(JSON.parse(JSON.stringify(file)))).toEqual(file);
	});

	test("rejects files from a newer version with an upgrade hint", () => {
		expect(() => parseProjectFile({ format: "design-studio", version: PROJECT_VERSION + 1, pages: [] })).toThrow(/newer Design Studio/);
	});

	test("rejects non-projects and invalid projects", () => {
		expect(() => parseProjectFile(null)).toThrow(ProjectFormatError);
		expect(() => parseProjectFile({ hello: "world" })).toThrow(ProjectFormatError);
		expect(() => parseProjectFile({ format: "design-studio", version: 2, name: "x", savedAt: "", pages: [] })).toThrow(/pages/);
	});
});
