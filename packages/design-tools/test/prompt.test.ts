import { describe, expect, test } from "bun:test";
import { DESIGN_SYSTEM_PROMPT, systemPromptFor } from "../src/index.ts";

describe("systemPromptFor", () => {
	test("canvas projects get the document model and canvas workflow, not the code guide", () => {
		const canvas = systemPromptFor("canvas");
		expect(canvas).toContain("\n# The document model");
		expect(canvas).toContain("\n# Design principles");
		expect(canvas).not.toContain("\n# Websites and web apps");
	});

	test("websites and web apps get the code guide and the design principles, not the document model", () => {
		for (const type of ["website", "app"] as const) {
			const code = systemPromptFor(type);
			expect(code).toContain("\n# Websites and web apps");
			expect(code).toContain("\n# Design principles");
			expect(code).not.toContain("\n# The document model");
		}
	});

	test("every part of the full prompt reaches one project type or the other", () => {
		for (const line of DESIGN_SYSTEM_PROMPT.split("\n").filter(Boolean)) {
			expect(systemPromptFor("canvas").includes(line) || systemPromptFor("website").includes(line)).toBe(true);
		}
	});
});
