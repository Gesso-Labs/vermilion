/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	activitySummary,
	changedFiles,
	designEdits,
	formatClock,
	formatDuration,
	latestSentence,
	openFailures,
	type StepInfo,
	stepArg,
	stepVerb,
	thinkingLabel,
} from "../src/agent/activity";

const read = (path: string, status: StepInfo["status"] = "done"): StepInfo => ({ name: "code_read_file", args: { path }, status });
const edit = (path: string, status: StepInfo["status"] = "done"): StepInfo => ({ name: "code_edit_file", args: { path }, status });

describe("activitySummary", () => {
	test("summarizes kinds in first-seen order, counting distinct files", () => {
		const steps: StepInfo[] = [
			{ name: "code_list_files", args: {}, status: "done" },
			...["app/page.tsx", "app/layout.tsx", "components/Hero.tsx", "app/globals.css", "app/page.tsx"].map((p) => read(p)),
			{ name: "site_pages", args: {}, status: "done" },
			edit("app/page.tsx"),
			edit("components/Hero.tsx"),
			edit("app/page.tsx"),
			{ name: "site_check", args: {}, status: "done" },
		];
		expect(activitySummary(steps)).toBe("Listed files · Read 4 files · Listed pages · Edited 2 files · Checked the site");
	});

	test("singular units, running steps and failures", () => {
		expect(activitySummary([read("a.ts", "running")])).toBe("Read 1 file");
		expect(activitySummary([edit("a.ts", "error"), edit("b.ts")])).toBe("Edited 2 files");
	});

	test("openFailures keeps failures that no retry of the same call superseded", () => {
		const failedB = edit("b.ts", "error");
		expect(openFailures([edit("a.ts", "error"), failedB, edit("a.ts"), read("c.ts")])).toEqual([failedB]);
	});

	test("counts calls when there is no argument to tell them apart", () => {
		expect(
			activitySummary([
				{ name: "generate_image", args: {}, status: "done" },
				{ name: "generate_image", status: "done" },
			]),
		).toBe("Generated 2 images");
	});

	test("unknown tools use their name; no steps → empty", () => {
		expect(activitySummary([{ name: "mystery_tool", status: "done" }])).toBe("mystery_tool");
		expect(activitySummary([{ name: "constructor", status: "done" }])).toBe("constructor");
		expect(activitySummary([])).toBe("");
	});
});

describe("steps", () => {
	test("verbs follow the status", () => {
		expect(stepVerb(read("a.ts", "running"))).toBe("Reading");
		expect(stepVerb(read("a.ts"))).toBe("Read");
		expect(stepVerb(edit("a.ts", "error"))).toBe("Editing");
		expect(stepVerb({ name: "site_check", status: "done" })).toBe("Checked the site");
	});

	test("arguments are read defensively", () => {
		expect(stepArg("code_edit_file", { path: "app/page.tsx", old_string: "x" })).toBe("app/page.tsx");
		expect(stepArg("site_screenshot", { route: "/pricing", widths: [1440, 390] })).toBe("/pricing · 1440, 390 px");
		expect(stepArg("site_screenshot", {})).toBe("/");
		expect(stepArg("design_update", { changes: [{ id: "l1" }, { id: 2 }, null, { id: "l3" }] })).toBe("l1, l3");
		expect(stepArg("design_delete", { ids: ["a", "b"] })).toBe("a b");
		expect(stepArg("code_read_file", "not an object")).toBe("");
		expect(stepArg("code_read_file", null)).toBe("");
	});
});

describe("run results", () => {
	test("changed files: successful writes, edits and deletes, once each", () => {
		const steps: StepInfo[] = [
			read("app/page.tsx"),
			edit("app/page.tsx"),
			edit("components/Hero.tsx", "error"),
			{ name: "code_write_file", args: { path: "components/Nav.tsx" }, status: "done" },
			edit("app/page.tsx"),
			{ name: "code_delete_file", args: { path: "old.tsx" }, status: "done" },
		];
		expect(changedFiles(steps)).toEqual(["app/page.tsx", "components/Nav.tsx", "old.tsx"]);
	});

	test("design edits count successful design changes only", () => {
		const steps: StepInfo[] = [
			{ name: "design_read", status: "done" },
			{ name: "design_update", status: "done" },
			{ name: "design_insert", status: "error" },
			{ name: "design_render", status: "done" },
			{ name: "design_write", status: "done" },
		];
		expect(designEdits(steps)).toBe(2);
	});
});

describe("durations and thinking", () => {
	test("formatDuration", () => {
		expect(formatDuration(420)).toBe("0.4 s");
		expect(formatDuration(12_900)).toBe("12 s");
		expect(formatDuration(65_000)).toBe("1 m 05 s");
		expect(formatDuration(-5)).toBe("<0.1 s");
		expect(formatDuration(60)).toBe("<0.1 s");
	});

	test("thinkingLabel", () => {
		expect(thinkingLabel(true, 5000)).toBe("Thinking…");
		expect(thinkingLabel(false, 12_400)).toBe("Thought for 12 s");
		expect(thinkingLabel(false, 300)).toBe("Thought for a moment");
		expect(thinkingLabel(false)).toBe("Thought");
		expect(thinkingLabel(false, undefined, "  Read the page,\nthen edit it. ")).toBe("Thought · 6 words");
		expect(thinkingLabel(false, 2000, "ignored when timed")).toBe("Thought for 2 s");
	});

	test("formatClock", () => {
		expect(formatClock(42_400)).toBe("0:42");
		expect(formatClock(252_000)).toBe("4:12");
		expect(formatClock(3_723_000)).toBe("1:02:03");
	});

	test("latestSentence shows the newest finished sentence and never cuts mid-word", () => {
		expect(latestSentence("First idea.\n\n  Then   the hero \n\n")).toBe("First idea.");
		expect(latestSentence("The hero needs work. Its headline is too small at 390 px.")).toBe("Its headline is too small at 390 px.");
		expect(latestSentence("Still writing the intro and asset prep: I'm sna")).toBe("Still writing the intro and asset prep:");
		expect(latestSentence("Still writing the intro and I'm sna")).toBe("Still writing the intro and I'm…");
		expect(latestSentence("")).toBe("");
		expect(latestSentence("alpha beta gamma delta.", 12)).toBe("alpha beta…");
	});
});
