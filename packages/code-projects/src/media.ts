/**
 * A project's media: images and videos under `public/` (served by the site from `/`), checked against their type by
 * their first bytes, with the pixel size of raster images read from the file header. Also the raw bytes of any project
 * file, and the images attached to prompts (`.vermilion/attachments/`), which only the server and the agent's tools
 * reach.
 */
import type { Dirent } from "node:fs";
import { type FileHandle, mkdir, open, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, type MediaFile, VIDEO_TYPES } from "@design-studio/workspace";
import { CodeProjectError, isNotFound } from "./errors.ts";
import { MAX_LISTED_FILES } from "./files.ts";
import { realRoot, resolveProjectPath } from "./paths.ts";

export type ImageType = keyof typeof IMAGE_TYPES;
export type VideoType = keyof typeof VIDEO_TYPES;
export type MediaType = ImageType | VideoType;

const isImageType = (type: string): type is ImageType => Object.hasOwn(IMAGE_TYPES, type);
const isVideoType = (type: string): type is VideoType => Object.hasOwn(VIDEO_TYPES, type);
export const isMediaType = (type: string): type is MediaType => isImageType(type) || isVideoType(type);

/** The media type a file name stands for, by its extension. */
const MEDIA_BY_EXTENSION = new Map<string, MediaType>([
	...Object.entries(IMAGE_TYPES).map(([type, ext]) => [ext, type as ImageType] as const),
	...Object.entries(VIDEO_TYPES).map(([type, ext]) => [ext, type as VideoType] as const),
	["jpeg", "image/jpeg"],
]);

/** Content types of other files the raw route serves; everything else is application/octet-stream. */
const OTHER_TYPES: Record<string, string> = {
	ico: "image/x-icon",
	bmp: "image/bmp",
	mov: "video/quicktime",
	mp3: "audio/mpeg",
	wav: "audio/wav",
	ogg: "audio/ogg",
	woff: "font/woff",
	woff2: "font/woff2",
	ttf: "font/ttf",
	otf: "font/otf",
	pdf: "application/pdf",
	json: "application/json; charset=utf-8",
	css: "text/css; charset=utf-8",
};
const TEXT_EXTENSIONS = new Set("ts tsx js jsx mjs cjs mts cts md mdx txt html htm xml yml yaml toml csv env".split(" "));

const extensionOf = (file: string) => path.extname(file).slice(1).toLowerCase();

export function contentTypeOf(file: string): string {
	const ext = extensionOf(file);
	return (
		MEDIA_BY_EXTENSION.get(ext) ?? OTHER_TYPES[ext] ?? (TEXT_EXTENSIONS.has(ext) ? "text/plain; charset=utf-8" : "application/octet-stream")
	);
}

// ---------- Sniffing and sizes ----------

const ascii = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u24le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

const SVG_START = /^\s*(?:<\?xml[^>]*>\s*)?(?:(?:<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)*<svg[\s>]/i;

/** The ISO BMFF brands (`ftyp` box) of an AVIF/MP4 file. */
function brands(bytes: Uint8Array): string[] {
	const end = Math.min(bytes.length, Math.max(u32be(bytes, 0), 16));
	const found = [ascii(bytes, 8, 4)];
	for (let at = 16; at + 4 <= end; at += 4) found.push(ascii(bytes, at, 4));
	return found;
}

/** The media type the file's first bytes show, or null when they aren't one of IMAGE_TYPES / VIDEO_TYPES. */
export function sniffMediaType(bytes: Uint8Array): MediaType | null {
	if (bytes.length >= 8 && u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a) return "image/png";
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
	if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(bytes, 0, 6))) return "image/gif";
	if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
	if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
		const all = brands(bytes);
		if (all.includes("avif") || all.includes("avis")) return "image/avif";
		// QuickTime and HEIF still images share the box format but aren't MP4 video.
		if (/^(qt {2}|heic|heix|heim|heis|mif1|msf1|crx )$/.test(all[0] ?? "")) return null;
		return "video/mp4";
	}
	if (bytes.length >= 4 && u32be(bytes, 0) === 0x1a45dfa3) {
		return ascii(bytes, 4, Math.min(60, bytes.length - 4)).includes("webm") ? "video/webm" : null;
	}
	const head = new TextDecoder("utf-8").decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, "");
	return SVG_START.test(head) ? "image/svg+xml" : null;
}

function jpegSize(b: Uint8Array): [number, number] | null {
	let at = 2;
	while (at + 9 < b.length) {
		if (b[at] !== 0xff) return null;
		const marker = b[at + 1];
		if (marker === 0xff) {
			at++;
			continue;
		}
		// Markers without a length: TEM, RST0–7, SOI, EOI.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
			at += 2;
			continue;
		}
		if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
			return [u16be(b, at + 7), u16be(b, at + 5)];
		}
		at += 2 + u16be(b, at + 2);
	}
	return null;
}

function webpSize(b: Uint8Array): [number, number] | null {
	if (b.length < 25) return null;
	const chunk = ascii(b, 12, 4);
	if (chunk === "VP8 " && b.length >= 30) return [u16le(b, 26) & 0x3fff, u16le(b, 28) & 0x3fff];
	if (chunk === "VP8L" && b[20] === 0x2f) {
		return [1 + (((b[22] & 0x3f) << 8) | b[21]), 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6))];
	}
	if (chunk === "VP8X" && b.length >= 30) return [1 + u24le(b, 24), 1 + u24le(b, 27)];
	return null;
}

/** The largest `ispe` (image spatial extents) in the AVIF's meta box: the primary image, not its thumbnails or tiles. */
function avifSize(b: Uint8Array): [number, number] | null {
	let best: [number, number] | null = null;
	const CONTAINERS: Record<string, number> = { meta: 4, iprp: 0, ipco: 0 };
	const walk = (start: number, end: number) => {
		let at = start;
		while (at + 8 <= end) {
			let size = u32be(b, at);
			const type = ascii(b, at + 4, 4);
			let header = 8;
			if (size === 1) {
				if (at + 16 > end) return;
				size = u32be(b, at + 8) * 2 ** 32 + u32be(b, at + 12);
				header = 16;
			} else if (size === 0) size = end - at;
			if (size < header || at + size > end) return;
			const skip = CONTAINERS[type];
			if (skip !== undefined) walk(at + header + skip, at + size);
			else if (type === "ispe" && size >= 20) {
				const w = u32be(b, at + 12);
				const h = u32be(b, at + 16);
				if (!best || w * h > best[0] * best[1]) best = [w, h];
			}
			at += size;
		}
	};
	walk(0, b.length);
	return best;
}

/** Pixel size of a raster image from its header; null for SVG, video, or a header that can't be read. */
export function imageSize(bytes: Uint8Array, type: string): { width: number; height: number } | null {
	let size: [number, number] | null = null;
	if (type === "image/png" && bytes.length >= 24 && ascii(bytes, 12, 4) === "IHDR") size = [u32be(bytes, 16), u32be(bytes, 20)];
	else if (type === "image/gif" && bytes.length >= 10) size = [u16le(bytes, 6), u16le(bytes, 8)];
	else if (type === "image/jpeg") size = jpegSize(bytes);
	else if (type === "image/webp") size = webpSize(bytes);
	else if (type === "image/avif") size = avifSize(bytes);
	if (!size) return null;
	const [width, height] = size;
	return width > 0 && height > 0 && Number.isSafeInteger(width) && Number.isSafeInteger(height) ? { width, height } : null;
}

/** Enough of a file's start for its header (JPEG metadata before the frame header can be long). */
const HEADER_BYTES = 256 * 1024;

async function readHead(abs: string): Promise<Uint8Array> {
	const handle = await open(abs, "r");
	try {
		const buffer = new Uint8Array(HEADER_BYTES);
		const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
		return buffer.subarray(0, bytesRead);
	} finally {
		await handle.close();
	}
}

// ---------- Media files ----------

const folderOf = (type: MediaType) => (isImageType(type) ? "images" : "videos");

function mediaFile(rel: string, type: MediaType, bytes: number, size: { width: number; height: number } | null): MediaFile {
	return {
		path: rel,
		url: `/${rel.split("/").slice(1).map(encodeURIComponent).join("/")}`,
		kind: isImageType(type) ? "image" : "video",
		type,
		bytes,
		width: size?.width ?? null,
		height: size?.height ?? null,
	};
}

/** Every image and video under `public/` (by extension), with the size of raster images; symlinks are skipped. */
export async function listMedia(dir: string): Promise<MediaFile[]> {
	const root = await realRoot(dir);
	const media: MediaFile[] = [];
	const pending = ["public"];
	while (pending.length && media.length < MAX_LISTED_FILES) {
		const rel = pending.pop() ?? "";
		let dirents: Dirent[];
		try {
			dirents = await readdir(path.join(root, rel), { withFileTypes: true });
		} catch (err) {
			if (isNotFound(err)) continue;
			throw err;
		}
		for (const d of dirents) {
			const child = `${rel}/${d.name}`;
			if (d.isDirectory()) pending.push(child);
			const type = d.isFile() ? MEDIA_BY_EXTENSION.get(extensionOf(d.name)) : undefined;
			if (!type) continue;
			const abs = path.join(root, child);
			let bytes: number;
			try {
				bytes = (await stat(abs)).size;
			} catch (err) {
				if (isNotFound(err)) continue;
				throw err;
			}
			const size = isImageType(type) && type !== "image/svg+xml" ? imageSize(await readHead(abs), type) : null;
			media.push(mediaFile(child, type, bytes, size));
			if (media.length >= MAX_LISTED_FILES) break;
		}
	}
	return media.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const MAX_NAME_CHARS = 60;

/** A safe file name stem: the name without folders and extension, lowercase ASCII letters, digits and dashes. */
export function mediaStem(name: string, kind: MediaFile["kind"]): string {
	const base = (name.split(/[\\/]/).pop() ?? "").replace(/\.[^.]*$/, "");
	const stem = base
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, MAX_NAME_CHARS)
		.replace(/^-+|-+$/g, "");
	if (!stem) return kind;
	return DEVICE_NAME.test(stem) ? `${stem}-${kind}` : stem;
}

/** Checks the type, the size cap and that the bytes really are of that type. */
function checkMedia(bytes: Uint8Array, type: string): MediaType {
	if (!isMediaType(type)) {
		const allowed = [...Object.keys(IMAGE_TYPES), ...Object.keys(VIDEO_TYPES)].join(", ");
		throw new CodeProjectError("invalid", `"${type}" isn't a supported image or video type (${allowed}).`);
	}
	const limit = isImageType(type) ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
	if (bytes.length > limit) {
		throw new CodeProjectError("too_large", `The file is ${bytes.length} bytes; ${folderOf(type)} are limited to ${limit} bytes.`);
	}
	if (!bytes.length) throw new CodeProjectError("invalid", "The file is empty.");
	const actual = sniffMediaType(bytes);
	if (actual !== type) {
		throw new CodeProjectError("invalid", `The file isn't ${type}${actual ? `: its content is ${actual}` : ""}.`);
	}
	return type;
}

/** Creates `abs` with `bytes`; false when a file of that name already exists. */
async function createFile(abs: string, bytes: Uint8Array): Promise<boolean> {
	let handle: FileHandle;
	try {
		handle = await open(abs, "wx");
	} catch (err) {
		if (err instanceof Error && "code" in err && err.code === "EEXIST") return false;
		throw err;
	}
	try {
		await handle.writeFile(bytes);
	} finally {
		await handle.close();
	}
	return true;
}

async function makeFolder(abs: string, rel: string): Promise<void> {
	try {
		await mkdir(abs, { recursive: true });
	} catch (err) {
		if (err instanceof Error && "code" in err && (err.code === "EEXIST" || err.code === "ENOTDIR")) {
			throw new CodeProjectError("invalid", `A file is in the way of the ${rel} folder.`);
		}
		throw err;
	}
}

const MAX_SUFFIX = 999;

/**
 * Saves an image into `public/images/` or a video into `public/videos/` under a safe name with the type's extension;
 * an existing name gets "-2", "-3"…. `record` is told the project path before and after the write.
 */
export async function saveMedia(
	dir: string,
	name: string,
	bytes: Uint8Array,
	type: string,
	record?: (rel: string) => void,
): Promise<MediaFile> {
	const media = checkMedia(bytes, type);
	const kind = isImageType(media) ? "image" : "video";
	const ext = isImageType(media) ? IMAGE_TYPES[media] : VIDEO_TYPES[media];
	const stem = mediaStem(name, kind);
	const folder = `public/${folderOf(media)}`;
	for (let n = 1; n <= MAX_SUFFIX; n++) {
		const { rel, abs } = await resolveProjectPath(dir, `${folder}/${n === 1 ? stem : `${stem}-${n}`}.${ext}`, "write");
		if (n === 1) await makeFolder(path.dirname(abs), folder);
		record?.(rel);
		if (!(await createFile(abs, bytes))) continue;
		record?.(rel);
		return mediaFile(rel, media, bytes.length, isImageType(media) ? imageSize(bytes, media) : null);
	}
	throw new CodeProjectError("conflict", `${folder} already has ${MAX_SUFFIX} files named ${stem}.`);
}

// ---------- Raw files ----------

export interface RawFile {
	path: string;
	/** The Content-Type to serve it with, from its extension. */
	type: string;
	/** The file on disk, read lazily (slice it for range requests). */
	file: Blob;
}

/** Any project file (readable per `resolveProjectPath`) up to MAX_VIDEO_BYTES, for serving its bytes. */
export async function rawFile(dir: string, file: string): Promise<RawFile> {
	const { rel, abs } = await resolveProjectPath(dir, file, "read");
	let size: number;
	try {
		const stats = await stat(abs);
		if (!stats.isFile()) throw new CodeProjectError("invalid", `${rel} is a folder, not a file.`);
		size = stats.size;
	} catch (err) {
		if (isNotFound(err)) throw new CodeProjectError("not_found", `There is no file ${rel}.`);
		throw err;
	}
	if (size > MAX_VIDEO_BYTES)
		throw new CodeProjectError("too_large", `${rel} is ${size} bytes; files are served up to ${MAX_VIDEO_BYTES} bytes.`);
	return { path: rel, type: contentTypeOf(rel), file: Bun.file(abs) };
}

// ---------- Prompt attachments ----------

const ATTACHMENTS = ".vermilion/attachments";
const ATTACHMENT_NAME = /^(\d{1,9})\.([a-z]+)$/;

/**
 * Saves the images attached to a prompt as `.vermilion/attachments/<n>.<ext>`, numbered on from the folder's highest
 * number, typed by their content. Images of other types or over MAX_IMAGE_BYTES are skipped. Returns the saved paths.
 */
export async function saveAttachments(dir: string, images: readonly Uint8Array[]): Promise<string[]> {
	const folder = path.join(await realRoot(dir), ...ATTACHMENTS.split("/"));
	await mkdir(folder, { recursive: true });
	let n = 0;
	for (const name of await readdir(folder)) n = Math.max(n, Number(ATTACHMENT_NAME.exec(name)?.[1] ?? 0));
	const saved: string[] = [];
	for (const bytes of images) {
		const type = sniffMediaType(bytes);
		if (!type || !isImageType(type) || bytes.length > MAX_IMAGE_BYTES) continue;
		let name: string;
		do name = `${++n}.${IMAGE_TYPES[type]}`;
		while (!(await createFile(path.join(folder, name), bytes)));
		saved.push(`${ATTACHMENTS}/${name}`);
	}
	return saved;
}

export interface Attachment {
	bytes: Uint8Array;
	type: MediaType;
}

/** An attachment saved by `saveAttachments`, by its project path, with its type. */
export async function readAttachment(dir: string, file: string): Promise<Attachment> {
	const rel = file.replace(/\\/g, "/").replace(/^\.\//, "");
	const name = rel.startsWith(`${ATTACHMENTS}/`) ? rel.slice(ATTACHMENTS.length + 1) : "";
	if (!ATTACHMENT_NAME.test(name)) throw new CodeProjectError("invalid", `"${file}" isn't an attachment path (${ATTACHMENTS}/<n>.<ext>).`);
	let bytes: Uint8Array;
	try {
		bytes = new Uint8Array(await readFile(path.join(await realRoot(dir), ...ATTACHMENTS.split("/"), name)));
	} catch (err) {
		if (isNotFound(err)) throw new CodeProjectError("not_found", `There is no attachment ${rel}.`);
		throw err;
	}
	const type = sniffMediaType(bytes);
	if (!type) throw new CodeProjectError("invalid", `${rel} isn't a supported image.`);
	return { bytes, type };
}
