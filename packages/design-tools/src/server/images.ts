/** Turns an image source (URL, local file such as a generate_image result, or data URL) into a data URL. */
import { fileURLToPath } from "node:url";
import { BROWSER_HEADERS } from "./page-images.ts";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const toDataUrl = (bytes: ArrayBuffer, type: string) => `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

export async function resolveImage(source: string, signal?: AbortSignal): Promise<string> {
	const src = source.trim();
	if (/^data:image\//i.test(src)) return src;
	if (/^https?:\/\//i.test(src)) {
		const res = await fetch(src, {
			signal,
			redirect: "follow",
			headers: { ...BROWSER_HEADERS, accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
		});
		if (!res.ok) throw new Error(`Downloading the image failed with HTTP ${res.status}.`);
		const type = res.headers.get("content-type")?.split(";")[0].trim() ?? "";
		if (!type.startsWith("image/")) {
			throw new Error(
				`That URL returned "${type || "unknown content"}", not an image. Use find_product_images on the product page to get direct image URLs.`,
			);
		}
		const bytes = await res.arrayBuffer();
		if (bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("That image is larger than 20 MB.");
		return toDataUrl(bytes, type);
	}
	const file = Bun.file(src.startsWith("file:") ? fileURLToPath(src) : src);
	if (!(await file.exists())) throw new Error(`No image file at ${src}.`);
	const type = file.type.split(";")[0];
	if (!type.startsWith("image/")) throw new Error(`${src} is not an image (${type}).`);
	if (file.size > MAX_IMAGE_BYTES) throw new Error("That image is larger than 20 MB.");
	return toDataUrl(await file.arrayBuffer(), type);
}
