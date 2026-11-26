/**
 * Server-side half of the design tools: validates every tool call against its schema, runs the tools that
 * need the server (image downloads, page scraping) and forwards the rest to the studio tab.
 */
import type { ToolExecutor } from "@design-studio/agent-core";
import type { ToolOutput } from "@design-studio/protocol";
import type { z } from "zod";
import { DESIGN_TOOLS } from "../index.ts";
import { resolveImage } from "./images.ts";
import { findPageImages, type ImagePreview, previewImage } from "./page-images.ts";

/** Runs a design tool inside the studio tab (see apps/agent-server bridge). */
export type StudioCall = (name: string, args: unknown, signal: AbortSignal | undefined) => Promise<ToolOutput>;

const toolsByName = new Map(DESIGN_TOOLS.map((t) => [t.name, t]));

function issues(error: z.ZodError): string {
	return error.issues.map((i) => `${i.path.join(".") || "arguments"}: ${i.message}`).join("; ");
}

export function createToolExecutor(callStudio: StudioCall): ToolExecutor {
	return async (name, rawArgs, signal) => {
		const tool = toolsByName.get(name);
		if (!tool) throw new Error(`Unknown design tool "${name}".`);
		const parsed = tool.input.safeParse(rawArgs ?? {});
		if (!parsed.success) throw new Error(`Invalid arguments for ${name}: ${issues(parsed.error)}`);
		const args = parsed.data;
		switch (name) {
			case "design_add_image": {
				const { source, ...rest } = args;
				return callStudio(name, { ...rest, data_url: await resolveImage(String(source), signal) }, signal);
			}
			case "find_product_images":
				return findProductImages(String(args.page_url), typeof args.previews === "number" ? args.previews : 4, signal);
			default:
				return callStudio(name, args, signal);
		}
	};
}

function describePreview(p: ImagePreview): string {
	const background =
		p.whiteBorder > 0.85 ? "studio shot on white" : p.whiteBorder > 0.5 ? "mostly light background" : "busy/coloured background";
	return `${p.width}×${p.height}px, ${background}`;
}

async function findProductImages(pageUrl: string, previewCount: number, signal: AbortSignal | undefined): Promise<ToolOutput> {
	const { title, images } = await findPageImages(pageUrl, signal);
	if (!images.length) throw new Error("No usable images found on that page. Try another retailer or the brand's own product page.");
	const count = Math.max(0, Math.min(6, Math.round(previewCount)));
	const previews = await Promise.all(
		images.slice(0, count).map((img) => previewImage(img.url, signal).catch((err: unknown) => toError(err))),
	);
	const shown: ImagePreview[] = [];
	const lines = images.map((img, i) => {
		const p = previews[i];
		let info = "";
		if (p instanceof Error) info = ` (preview failed: ${p.message})`;
		else if (p) {
			shown.push(p);
			info = ` — preview #${shown.length}: ${describePreview(p)}`;
		}
		return `${i + 1}. [${img.source}] ${img.url}${img.alt ? ` alt="${img.alt}"` : ""}${img.width ? ` ~${img.width}w` : ""}${info}`;
	});
	return {
		text: `${title ? `Page: ${title}\n` : ""}Images (best candidates first):\n${lines.join("\n")}`,
		images: shown.map((p) => ({ data: p.data, mimeType: "image/jpeg" })),
	};
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

export { resolveImage } from "./images.ts";
export { extractPageImages, findPageImages } from "./page-images.ts";
