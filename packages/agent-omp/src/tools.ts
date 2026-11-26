/** Turns the adapter-neutral `AgentTool`s into omp custom tools. */
import type { AgentTool, ToolExecutor } from "@design-studio/agent-core";
import { z } from "zod";
import type { OmpCustomTool } from "./sdk.ts";

/**
 * The JSON Schema omp gets for a tool. omp accepts plain JSON Schema `parameters` (as for MCP tools):
 * it validates calls against the document (with its LLM-quirk repairs) and sends it to the model.
 * Objects are closed like omp's own schemas, so unknown keys are healed away before the tool runs, and
 * `$schema` is dropped because some providers reject it in tool definitions.
 */
export function toOmpParameters(schema: z.ZodObject): Record<string, unknown> {
	const { $schema: _dialect, ...json } = z.toJSONSchema(schema, {
		io: "input",
		unrepresentable: "throw",
		override: (ctx) => {
			const def = ctx.zodSchema._zod.def;
			if (def.type === "object" && !def.catchall && ctx.jsonSchema.additionalProperties === undefined) {
				ctx.jsonSchema.additionalProperties = false;
			}
		},
	});
	return json;
}

export function toOmpTool(tool: AgentTool, execute: ToolExecutor): OmpCustomTool {
	return {
		name: tool.name,
		label: tool.label,
		description: tool.description,
		parameters: toOmpParameters(tool.input),
		loadMode: "essential",
		approval: "read",
		async execute(_toolCallId, params, _onUpdate, _ctx, signal) {
			const out = await execute(tool.name, params, signal);
			return {
				content: [
					{ type: "text", text: out.text },
					...(out.images ?? []).map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
				],
				details: out.details,
			};
		},
	};
}
