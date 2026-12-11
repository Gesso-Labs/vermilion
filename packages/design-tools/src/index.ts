/**
 * The tools every agent gets, defined once with zod and converted by each agent adapter: DESIGN_TOOLS for canvas
 * projects and CODE_TOOLS (./code-tools.ts) for code projects (websites and web apps).
 *
 * Most design tools run inside the studio tab (packages/editor-engine/src/agent/agent-tools.ts). The code tools and
 * a few design tools need the server instead (see ./server): no browser CORS limits, file access, image processing,
 * rendering.
 */
import type { AgentTool } from "@design-studio/agent-core";
import { z } from "zod";

export { CODE_TOOLS } from "./code-tools.ts";
export { DESIGN_SYSTEM_PROMPT, libraryContext, systemPromptFor } from "./prompt.ts";

const ARRANGE_ACTIONS = [
	"front",
	"back",
	"forward",
	"backward",
	"group",
	"ungroup",
	"align_left",
	"align_hcenter",
	"align_right",
	"align_top",
	"align_vmiddle",
	"align_bottom",
	"distribute_horizontal",
	"distribute_vertical",
	"flip_horizontal",
	"flip_vertical",
] as const;

const cssValue = z.union([z.string(), z.number(), z.null()]);

export const DESIGN_TOOLS: AgentTool[] = [
	{
		name: "design_read",
		label: "Read design",
		description:
			"Read the current design: artboard size and background, the layer tree (ids, types, names, geometry, text), the user's current selection, the available fonts, and (by default) the full artboard HTML. Call this before changing anything.",
		input: z.object({
			include_html: z
				.boolean()
				.optional()
				.describe("Include the full artboard HTML (default true). Pass false for a quick look at the layer tree."),
		}),
	},
	{
		name: "design_render",
		label: "Render design",
		description:
			"Render the artboard to an image so you can SEE the result. Call it after every significant change and critique what you see. annotate draws each layer's outline and id; layer_id zooms in on one layer with some context around it.",
		input: z.object({
			max_size: z.number().optional().describe("Longest side of the image in px (256–1600, default 1024)."),
			annotate: z.boolean().optional().describe("Outline layers and label them with their ids."),
			layer_id: z.string().optional().describe("Zoom in on this layer."),
		}),
	},
	{
		name: "design_write",
		label: "Write design",
		description:
			'Replace the whole design. Pass a complete `<div id="artboard" data-name style="width; height; background">…layers…</div>`, or only the layers (the artboard keeps its size and background). Best for new designs and major reworks. Returns the resulting layer tree with ids.',
		input: z.object({ html: z.string().describe("Artboard HTML or the layer HTML to place inside the artboard.") }),
	},
	{
		name: "design_insert",
		label: "Insert layers",
		description:
			"Insert one or more new layers (HTML) without touching the others. By default they go on top of the artboard; use parent_id to insert into a group, before_id/after_id to control stacking order (later in the DOM = on top).",
		input: z.object({
			html: z.string().describe("One or more layer elements."),
			parent_id: z.string().optional().describe("Group to insert into."),
			before_id: z.string().optional().describe("Insert just below (before) this layer."),
			after_id: z.string().optional().describe("Insert just above (after) this layer."),
		}),
	},
	{
		name: "design_replace",
		label: "Replace layer",
		description: "Replace one layer with new HTML (keeps its id if the new element has none). Use it to rework a single element or group.",
		input: z.object({ id: z.string(), html: z.string() }),
	},
	{
		name: "design_update",
		label: "Update layers",
		description:
			'Precisely edit layers: set or remove CSS properties (kebab-case, e.g. {"font-size": "64px", "box-shadow": null}), replace text content, rename, or set attributes. Use id "artboard" to style the artboard. Cheapest way to make targeted changes.',
		input: z.object({
			changes: z.array(
				z.object({
					id: z.string(),
					style: z.record(z.string(), cssValue).optional().describe('CSS properties to set; null or "" removes the property.'),
					text: z.string().optional().describe("New text content (text layers)."),
					name: z.string().optional().describe("New layer name."),
					attributes: z
						.record(z.string(), z.union([z.string(), z.null()]))
						.optional()
						.describe("Attributes to set; null removes."),
				}),
			),
		}),
	},
	{
		name: "design_delete",
		label: "Delete layers",
		description: "Delete layers by id.",
		input: z.object({ ids: z.array(z.string()) }),
	},
	{
		name: "design_arrange",
		label: "Arrange layers",
		description:
			"Stacking order, grouping, alignment, distribution and flipping. A single layer aligns to its parent; several align to their combined bounds.",
		input: z.object({ ids: z.array(z.string()), action: z.enum(ARRANGE_ACTIONS) }),
	},
	{
		name: "design_artboard",
		label: "Artboard settings",
		description:
			"Change the artboard: size, name, background (any CSS background value, e.g. a color or a gradient) and whether content outside it is clipped.",
		input: z.object({
			width: z.number().optional(),
			height: z.number().optional(),
			name: z.string().optional(),
			background: z.string().optional(),
			clip: z.boolean().optional(),
		}),
	},
	{
		name: "design_add_image",
		label: "Add image",
		description:
			"Place an image as a new image layer. source can be an https image URL, a local file path (for example a generated image) or a data URL. The image is embedded so exports keep working. If only width is given, height follows the aspect ratio; with no size it fits ~60% of the artboard; with no position it is centered.",
		input: z.object({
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
	},
	{
		name: "find_product_images",
		label: "Find product images",
		description:
			"List the real images on a web page (usually a product page found with web search): product-data images, share images and large page images, as direct URLs ready for design_add_image (canvas) or code_add_media (websites and web apps). The first candidates come back as preview thumbnails with their size and whether they are studio shots on white, so you can pick the right shot by looking. Never guess image URLs; use this. If a chosen URL has a size parameter (e.g. ?width=750), raise it (e.g. 1500) for a sharper image. Brand sites and Unsplash often block automated access; retailer pages (e.g. GOAT, StockX, Zalando for sneakers) and Pexels usually work.",
		input: z.object({
			page_url: z.string().describe("A product page URL (brand site or retailer)."),
			previews: z.number().optional().describe("How many candidates to preview (0–6, default 4)."),
		}),
	},
	{
		name: "design_lint",
		label: "Check design",
		description:
			"Automated quality check: text contrast against what's actually behind it, overlapping text, content clipped by the artboard, near-miss alignments, tiny text, fonts that aren't available, and the content margins. Run it before you finish.",
		input: z.object({}),
	},
	{
		name: "design_undo",
		label: "Undo",
		description: "Undo your last change(s) in the studio's history, for example after a change that made things worse.",
		input: z.object({ steps: z.number().optional().describe("How many steps to undo (default 1).") }),
	},
];
