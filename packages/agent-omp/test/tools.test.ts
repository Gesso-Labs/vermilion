import { describe, expect, test } from "bun:test";
import { DESIGN_TOOLS } from "@design-studio/design-tools";
import { toOmpParameters, toOmpTool } from "../src/tools.ts";

const tool = (name: string) => {
	const t = DESIGN_TOOLS.find((x) => x.name === name);
	if (!t) throw new Error(`missing tool ${name}`);
	return t;
};

describe("toOmpParameters", () => {
	test("converts every design tool to a closed JSON Schema object", () => {
		for (const t of DESIGN_TOOLS) {
			const schema = toOmpParameters(t.input);
			expect(schema.type).toBe("object");
			expect(schema.additionalProperties).toBe(false);
			expect(schema).not.toHaveProperty("$schema");
		}
	});

	test("keeps records open, enums and descriptions", () => {
		expect(toOmpParameters(tool("design_update").input)).toEqual({
			type: "object",
			properties: {
				changes: {
					type: "array",
					items: {
						type: "object",
						properties: {
							id: { type: "string" },
							style: {
								description: 'CSS properties to set; null or "" removes the property.',
								type: "object",
								propertyNames: { type: "string" },
								additionalProperties: { type: ["string", "number", "null"] },
							},
							text: { description: "New text content (text layers).", type: "string" },
							name: { description: "New layer name.", type: "string" },
							attributes: {
								description: "Attributes to set; null removes.",
								type: "object",
								propertyNames: { type: "string" },
								additionalProperties: { type: ["string", "null"] },
							},
						},
						required: ["id"],
						additionalProperties: false,
					},
				},
			},
			required: ["changes"],
			additionalProperties: false,
		});
		const arrange = toOmpParameters(tool("design_arrange").input);
		expect(arrange.required).toEqual(["ids", "action"]);
		expect(arrange.properties).toMatchObject({ action: { type: "string", enum: expect.arrayContaining(["group", "align_left"]) } });
	});
});

describe("toOmpTool", () => {
	test("runs the executor and returns omp content blocks", async () => {
		const calls: unknown[] = [];
		const omp = toOmpTool(tool("design_render"), async (name, args) => {
			calls.push([name, args]);
			return { text: "Rendered", images: [{ data: "AAAA", mimeType: "image/png" }], details: { ok: true } };
		});
		const result = await omp.execute("t1", { annotate: true }, undefined, undefined, undefined);
		expect(calls).toEqual([["design_render", { annotate: true }]]);
		expect(result).toEqual({
			content: [
				{ type: "text", text: "Rendered" },
				{ type: "image", data: "AAAA", mimeType: "image/png" },
			],
			details: { ok: true },
		});
	});
});
