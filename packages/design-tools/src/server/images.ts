/**
 * Loads the images (and, where allowed, videos) the tools place: an http(s) URL, a local image file such as a
 * generate_image result, or an image data URL. The type comes from the content when it is a known image or video.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sniffMediaType } from "@design-studio/code-projects";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@design-studio/workspace";
import { BROWSER_HEADERS } from "./page-images.ts";

export interface LoadedMedia {
	bytes: Uint8Array;
	/** MIME type, e.g. "image/webp". */
	type: string;
	/** The source's file name ("hero.jpg"), or "" when it has none (data URLs). */
	name: string;
}

const megabytes = (bytes: number) => `${bytes / 1024 / 1024} MB`;

/** The response body, refusing more than `limit` bytes even when Content-Length is missing or wrong. */
async function readCapped(res: Response, limit: number): Promise<Uint8Array> {
	const tooLarge = () => new Error(`That file is larger than ${megabytes(limit)}.`);
	if (Number(res.headers.get("content-length") ?? 0) > limit) {
		await res.body?.cancel();
		throw tooLarge();
	}
	const chunks: Uint8Array[] = [];
	let size = 0;
	if (res.body) {
		for await (const chunk of res.body) {
			size += chunk.length;
			if (size > limit) throw tooLarge();
			chunks.push(chunk);
		}
	}
	return Buffer.concat(chunks, size);
}

function fromDataUrl(src: string): LoadedMedia {
	const match = /^data:([^;,]+)((?:;[^;,]*)*),/i.exec(src);
	const type = match?.[1]?.toLowerCase() ?? "";
	if (!match || !type.startsWith("image/")) throw new Error("Only image data URLs are supported (data:image/…;base64,…).");
	const payload = src.slice(match[0].length);
	const bytes = /;base64$/i.test(match[2] ?? "")
		? new Uint8Array(Buffer.from(payload, "base64"))
		: new TextEncoder().encode(decodeURIComponent(payload));
	if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`That image is larger than ${megabytes(MAX_IMAGE_BYTES)}.`);
	return { bytes, type: sniffMediaType(bytes) ?? type, name: "" };
}

/** Loads `source`; videos only from URLs, and only when `videos` is set. */
export async function loadMedia(source: string, options: { videos: boolean; signal?: AbortSignal | undefined }): Promise<LoadedMedia> {
	const src = source.trim();
	const { videos, signal } = options;
	if (/^data:/i.test(src)) return fromDataUrl(src);
	if (/^https?:\/\//i.test(src)) {
		const res = await fetch(src, {
			signal,
			redirect: "follow",
			headers: { ...BROWSER_HEADERS, accept: `image/avif,image/webp,image/*,${videos ? "video/*," : ""}*/*;q=0.8` },
		});
		if (!res.ok) {
			await res.body?.cancel();
			throw new Error(`Downloading ${src} failed with HTTP ${res.status}.`);
		}
		const header = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
		const accepted = (type: string) => type.startsWith("image/") || (videos && type.startsWith("video/"));
		// Some servers send media as application/octet-stream: the content decides then.
		if (header && !accepted(header) && header !== "application/octet-stream" && header !== "binary/octet-stream") {
			await res.body?.cancel();
			throw new Error(
				`That URL returned "${header}", not an image${videos ? " or video" : ""}. Use find_product_images on the product page to get direct image URLs.`,
			);
		}
		const bytes = await readCapped(res, videos && !header.startsWith("image/") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES);
		const type = sniffMediaType(bytes) ?? header;
		if (!accepted(type)) throw new Error(`That URL didn't return an image${videos ? " or video" : ""}.`);
		if (type.startsWith("image/") && bytes.length > MAX_IMAGE_BYTES) {
			throw new Error(`That image is larger than ${megabytes(MAX_IMAGE_BYTES)}.`);
		}
		let name = "";
		try {
			name = decodeURIComponent(path.posix.basename(new URL(res.url || src).pathname));
		} catch {
			// A malformed escape in the URL path: the file is just unnamed.
		}
		return { bytes, type, name };
	}
	const file = Bun.file(src.startsWith("file:") ? fileURLToPath(src) : src);
	if (!(await file.exists())) throw new Error(`No image file at ${src}.`);
	const type = file.type.split(";")[0] ?? "";
	if (!type.startsWith("image/")) {
		throw new Error(`${src} is not an image (${type})${type.startsWith("video/") ? ": videos can only be added from a URL" : ""}.`);
	}
	if (file.size > MAX_IMAGE_BYTES) throw new Error(`That image is larger than ${megabytes(MAX_IMAGE_BYTES)}.`);
	const bytes = new Uint8Array(await file.arrayBuffer());
	return { bytes, type: sniffMediaType(bytes) ?? type, name: path.basename(src) };
}

/** An image source as a data URL (what design_add_image embeds). */
export async function resolveImage(source: string, signal?: AbortSignal): Promise<string> {
	const { bytes, type } = await loadMedia(source, { videos: false, signal });
	return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
}
