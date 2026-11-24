/**
 * The design_* tools exposed to the agent. Most run inside the studio tab (see src/lib/studio/agent/agent-tools.js);
 * design_add_image first resolves its image source here, where there are no browser CORS limits.
 */
import { callStudio, type StudioResult } from "./bridge.ts";
import { resolveImage } from "./images.ts";
import type { Schema, ZodLike } from "./omp.ts";

const ARRANGE_ACTIONS = [
	"front", "back", "forward", "backward", "group", "ungroup",
	"align_left", "align_hcenter", "align_right", "align_top", "align_vmiddle", "align_bottom",
	"distribute_horizontal", "distribute_vertical", "flip_horizontal", "flip_vertical",
] as const;

type ToolParams = Record<string, unknown>;
type ToolRunner = (params: ToolParams, signal?: AbortSignal) => Promise<StudioResult>;

function tool(name: string, label: string, description: string, parameters: Schema, run?: ToolRunner) {
	return {
		name,
		label,
		description,
		parameters,
		loadMode: "essential",
		approval: "read",
		async execute(_id: string, params: ToolParams, _onUpdate: unknown, _ctx: unknown, signal?: AbortSignal) {
			const r = await (run ? run(params, signal) : callStudio(name, params, signal));
			return {
				content: [
					{ type: "text", text: r.text },
					...(r.images ?? []).map((i) => ({ type: "image", data: i.data, mimeType: i.mimeType })),
				],
				details: r.details,
			};
		},
	};
}

export function createDesignTools(z: ZodLike) {
	const cssValue = z.union([z.string(), z.number(), z.null()]);
	return [
		tool(
			"design_read",
			"Read design",
			"Read the current design: artboard size and background, the layer tree (ids, types, names, geometry, text), the user's current selection, the available fonts, and (by default) the full artboard HTML. Call this before changing anything.",
			z.object({
				include_html: z.boolean().optional().describe("Include the full artboard HTML (default true). Pass false for a quick look at the layer tree."),
			}),
		),
		tool(
			"design_render",
			"Render design",
			"Render the artboard to an image so you can SEE the result. Call it after every significant change and critique what you see. annotate draws each layer's outline and id; layer_id zooms in on one layer with some context around it.",
			z.object({
				max_size: z.number().optional().describe("Longest side of the image in px (256–1600, default 1024)."),
				annotate: z.boolean().optional().describe("Outline layers and label them with their ids."),
				layer_id: z.string().optional().describe("Zoom in on this layer."),
			}),
		),
		tool(
			"design_write",
			"Write design",
			'Replace the whole design. Pass a complete `<div id="artboard" data-name style="width; height; background">…layers…</div>`, or only the layers (the artboard keeps its size and background). Best for new designs and major reworks. Returns the resulting layer tree with ids.',
			z.object({ html: z.string().describe("Artboard HTML or the layer HTML to place inside the artboard.") }),
		),
		tool(
			"design_insert",
			"Insert layers",
			"Insert one or more new layers (HTML) without touching the others. By default they go on top of the artboard; use parent_id to insert into a group, before_id/after_id to control stacking order (later in the DOM = on top).",
			z.object({
				html: z.string().describe("One or more layer elements."),
				parent_id: z.string().optional().describe("Group to insert into."),
				before_id: z.string().optional().describe("Insert just below (before) this layer."),
				after_id: z.string().optional().describe("Insert just above (after) this layer."),
			}),
		),
		tool(
			"design_replace",
			"Replace layer",
			"Replace one layer with new HTML (keeps its id if the new element has none). Use it to rework a single element or group.",
			z.object({ id: z.string(), html: z.string() }),
		),
		tool(
			"design_update",
			"Update layers",
			'Precisely edit layers: set or remove CSS properties (kebab-case, e.g. {"font-size": "64px", "box-shadow": null}), replace text content, rename, or set attributes. Use id "artboard" to style the artboard. Cheapest way to make targeted changes.',
			z.object({
				changes: z.array(
					z.object({
						id: z.string(),
						style: z.record(cssValue).optional().describe('CSS properties to set; null or "" removes the property.'),
						text: z.string().optional().describe("New text content (text layers)."),
						name: z.string().optional().describe("New layer name."),
						attributes: z.record(z.union([z.string(), z.null()])).optional().describe("Attributes to set; null removes."),
					}),
				),
			}),
		),
		tool("design_delete", "Delete layers", "Delete layers by id.", z.object({ ids: z.array(z.string()) })),
		tool(
			"design_arrange",
			"Arrange layers",
			"Stacking order, grouping, alignment, distribution and flipping. A single layer aligns to its parent; several align to their combined bounds.",
			z.object({ ids: z.array(z.string()), action: z.enum(ARRANGE_ACTIONS) }),
		),
		tool(
			"design_artboard",
			"Artboard settings",
			"Change the artboard: size, name, background (any CSS background value, e.g. a color or a gradient) and whether content outside it is clipped.",
			z.object({
				width: z.number().optional(),
				height: z.number().optional(),
				name: z.string().optional(),
				background: z.string().optional(),
				clip: z.boolean().optional(),
			}),
		),
		tool(
			"design_add_image",
			"Add image",
			"Place an image as a new image layer. source can be an https image URL, a local file path (for example a generate_image result) or a data URL. The image is embedded so exports keep working. If only width is given, height follows the aspect ratio; with no size it fits ~60% of the artboard; with no position it is centered.",
			z.object({
				source: z.string(),
				x: z.number().optional(),
				y: z.number().optional(),
				width: z.number().optional(),
				height: z.number().optional(),
				fit: z.enum(["cover", "contain", "fill"]).optional().describe("object-fit (default cover)."),
				radius: z.number().optional().describe("Corner radius in px."),
				name: z.string().optional(),
				parent_id: z.string().optional(),
				before_id: z.string().optional(),
				after_id: z.string().optional(),
			}),
			async (params, signal) => {
				const { source: src, ...rest } = params;
				return callStudio("design_add_image", { ...rest, data_url: await resolveImage(String(src), signal) }, signal);
			},
		),
		tool(
			"design_lint",
			"Check design",
			"Automated quality check: text contrast against what's actually behind it, overlapping text, content clipped by the artboard, near-miss alignments, tiny text, fonts that aren't available, and the content margins. Run it before you finish.",
			z.object({}),
		),
		tool(
			"design_undo",
			"Undo",
			"Undo your last change(s) in the studio's history, for example after a change that made things worse.",
			z.object({ steps: z.number().optional().describe("How many steps to undo (default 1).") }),
		),
	];
}
