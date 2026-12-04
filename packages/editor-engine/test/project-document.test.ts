/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { createProjectFile, type ProjectFile, ProjectFile as ProjectFileSchema, primaryArtboard } from "@design-studio/document";
import { autosaveToProjectFile, withArtboardHtml } from "../src/project/document";

const ARTBOARD = '<div id="artboard" data-name="Poster" style="width: 100px; height: 100px;"></div>';
const EDITED = '<div id="artboard" data-name="Poster" style="width: 100px; height: 100px;"><div id="layer-1"></div></div>';

const project: ProjectFile = {
	format: "design-studio",
	version: 2,
	name: "Campaign",
	savedAt: "2026-01-01T00:00:00.000Z",
	pages: [
		{
			id: "page-1",
			name: "Ads",
			artboards: [
				{ id: "a1", html: ARTBOARD },
				{ id: "a2", html: '<div id="artboard" data-name="Story"></div>' },
			],
		},
		{ id: "page-2", name: "Social", artboards: [{ id: "a3", html: '<div id="artboard" data-name="Post"></div>' }] },
	],
};

describe("withArtboardHtml", () => {
	test("replaces only the edited artboard and keeps the other pages and artboards", () => {
		const savedAt = new Date("2026-12-04T10:00:00.000Z");
		const next = withArtboardHtml(project, "a1", EDITED, savedAt);
		expect(next).toEqual({
			...project,
			savedAt: savedAt.toISOString(),
			pages: [{ ...project.pages[0], artboards: [{ id: "a1", html: EDITED }, project.pages[0].artboards[1]] }, project.pages[1]],
		});
		expect(primaryArtboard(next).html).toBe(EDITED);
		// The loaded document is left untouched for the next save.
		expect(primaryArtboard(project).html).toBe(ARTBOARD);
		expect(ProjectFileSchema.safeParse(next).success).toBe(true);
	});

	test("rejects an artboard the project doesn't have", () => {
		expect(() => withArtboardHtml(project, "missing", EDITED, new Date())).toThrow('no artboard "missing"');
	});
});

describe("autosaveToProjectFile", () => {
	const savedAt = new Date("2026-12-04T10:00:00.000Z");

	test("converts the IndexedDB autosave into a one-artboard project", () => {
		const file = autosaveToProjectFile({ artboard: ARTBOARD, settings: { brand: null } }, null, savedAt);
		expect(file).toEqual(createProjectFile(ARTBOARD, savedAt));
		expect(file?.name).toBe("Poster");
	});

	test("falls back to the localStorage copy of the oldest versions", () => {
		const file = autosaveToProjectFile(undefined, JSON.stringify({ artboard: ARTBOARD }), savedAt);
		expect(file && primaryArtboard(file).html).toBe(ARTBOARD);
	});

	test("prefers IndexedDB over localStorage", () => {
		const file = autosaveToProjectFile({ artboard: EDITED }, JSON.stringify({ artboard: ARTBOARD }), savedAt);
		expect(file && primaryArtboard(file).html).toBe(EDITED);
	});

	test("returns null when there is no usable autosave", () => {
		expect(autosaveToProjectFile(undefined, null, savedAt)).toBeNull();
		expect(autosaveToProjectFile({ artboard: "  " }, "{not json", savedAt)).toBeNull();
		expect(autosaveToProjectFile({ settings: {} }, JSON.stringify([1, 2]), savedAt)).toBeNull();
	});
});
