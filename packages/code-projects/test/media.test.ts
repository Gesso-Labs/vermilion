import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MAX_IMAGE_BYTES } from "@design-studio/workspace";
import { CodePathError, CodeProjectError, createCodeProjects, imageSize, type MediaType, mediaStem, sniffMediaType } from "../src/index.ts";

const code = createCodeProjects();

const bytes = (...parts: (string | number[] | Uint8Array)[]) =>
	new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : [...p])));
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
const le16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff];
const le32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const box = (type: string, ...content: (string | number[] | Uint8Array)[]) => {
	const body = bytes(...content);
	return bytes(u32(8 + body.length), type, body);
};

const png = (w: number, h: number) =>
	bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], u32(13), "IHDR", u32(w), u32(h), [8, 6, 0, 0, 0]);
// SOI, an APP0 segment, then a progressive frame header (SOF2).
const jpeg = (w: number, h: number) =>
	bytes(
		[0xff, 0xd8, 0xff, 0xe0],
		u16(16),
		"JFIF\0",
		[1, 1, 0, 0, 1, 0, 1, 0, 0],
		[0xff, 0xc2],
		u16(17),
		[8],
		u16(h),
		u16(w),
		[3, 1, 0x22, 0],
	);
const gif = (w: number, h: number) => bytes("GIF89a", le16(w), le16(h), [0, 0, 0]);
const riff = (chunk: string, data: number[]) => bytes("RIFF", le32(4 + 8 + data.length), "WEBP", chunk, le32(data.length), data);
const webpLossy = (w: number, h: number) => riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(w), ...le16(h)]);
const webpLossless = (w: number, h: number) => riff("VP8L", [0x2f, ...le32((w - 1) | ((h - 1) << 14))]);
const webpExtended = (w: number, h: number) => riff("VP8X", [0x10, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]);
const ispe = (w: number, h: number) => box("ispe", [0, 0, 0, 0], u32(w), u32(h));
const avif = (w: number, h: number) =>
	bytes(box("ftyp", "avif", u32(0), "mif1miaf"), box("meta", [0, 0, 0, 0], box("iprp", box("ipco", ispe(320, 180), ispe(w, h)))));
const mp4 = bytes(box("ftyp", "isom", u32(0x200), "isomiso2mp41"), box("free"));
const webm = bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0x82, 0x84], "webm", [0x42, 0x87]);
const svg = new TextEncoder().encode('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');

async function rejection(promise: Promise<unknown>): Promise<CodeProjectError> {
	try {
		await promise;
	} catch (err) {
		if (err instanceof CodeProjectError) return err;
		throw err;
	}
	throw new Error("expected the operation to fail");
}

describe("media headers", () => {
	test("tell the type by content and read the pixel size of every raster format", () => {
		const cases: [Uint8Array, MediaType, { width: number; height: number } | null][] = [
			[png(1600, 900), "image/png", { width: 1600, height: 900 }],
			[jpeg(4032, 3024), "image/jpeg", { width: 4032, height: 3024 }],
			[gif(320, 240), "image/gif", { width: 320, height: 240 }],
			[webpLossy(1200, 630), "image/webp", { width: 1200, height: 630 }],
			[webpLossless(16383, 7), "image/webp", { width: 16383, height: 7 }],
			[webpExtended(2048, 1536), "image/webp", { width: 2048, height: 1536 }],
			[avif(3840, 2160), "image/avif", { width: 3840, height: 2160 }],
			[svg, "image/svg+xml", null],
			[mp4, "video/mp4", null],
			[webm, "video/webm", null],
		];
		for (const [data, type, size] of cases) {
			expect(sniffMediaType(data)).toBe(type);
			expect(imageSize(data, type)).toEqual(size);
		}
		expect(sniffMediaType(new TextEncoder().encode("<html><body>not an image</body></html>"))).toBeNull();
		expect(sniffMediaType(bytes(box("ftyp", "heic", u32(0), "mif1heic")))).toBeNull();
		expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 2]), "image/jpeg")).toBeNull();
	});

	test("file names become lowercase dashed stems", () => {
		expect(mediaStem("Hero Shot (final).PNG", "image")).toBe("hero-shot-final");
		expect(mediaStem("../../etc/passwd", "image")).toBe("passwd");
		expect(mediaStem("C:\\Users\\me\\Café crème.jpg", "image")).toBe("cafe-creme");
		expect(mediaStem("???.mp4", "video")).toBe("video");
		expect(mediaStem("", "image")).toBe("image");
		expect(mediaStem("CON.png", "image")).toBe("con-image");
	});
});

describe("project media", () => {
	let dir: string;
	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-media-"));
		await mkdir(path.join(dir, "app"));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("saves images and videos into public/ under safe, deduplicated names and lists them", async () => {
		const hero = await code.saveMedia(dir, "Hero Shot.png", png(1600, 900), "image/png");
		expect(hero).toEqual({
			path: "public/images/hero-shot.png",
			url: "/images/hero-shot.png",
			kind: "image",
			type: "image/png",
			bytes: png(1600, 900).length,
			width: 1600,
			height: 900,
		});
		expect(new Uint8Array(await readFile(path.join(dir, "public", "images", "hero-shot.png")))).toEqual(png(1600, 900));
		expect((await code.saveMedia(dir, "hero-shot.jpeg", jpeg(10, 20), "image/jpeg")).path).toBe("public/images/hero-shot.jpg");
		expect((await code.saveMedia(dir, "HERO shot.png", png(1, 1), "image/png")).path).toBe("public/images/hero-shot-2.png");
		expect((await code.saveMedia(dir, "hero-shot.png", png(1, 1), "image/png")).path).toBe("public/images/hero-shot-3.png");
		const clip = await code.saveMedia(dir, "Intro.MOV.mp4", mp4, "video/mp4");
		expect(clip).toMatchObject({
			path: "public/videos/intro-mov.mp4",
			url: "/videos/intro-mov.mp4",
			kind: "video",
			width: null,
			height: null,
		});

		// Files placed by hand count too, in any folder of public/, by extension.
		await mkdir(path.join(dir, "public", "brand"), { recursive: true });
		await writeFile(path.join(dir, "public", "brand", "logo mark.svg"), svg);
		await writeFile(path.join(dir, "public", "brand", "notes.txt"), "not media");
		await writeFile(path.join(dir, "app", "icon.png"), png(32, 32));
		const media = await code.listMedia(dir);
		expect(media.map((m) => m.path)).toEqual([
			"public/brand/logo mark.svg",
			"public/images/hero-shot-2.png",
			"public/images/hero-shot-3.png",
			"public/images/hero-shot.jpg",
			"public/images/hero-shot.png",
			"public/videos/intro-mov.mp4",
		]);
		expect(media[0]).toMatchObject({ url: "/brand/logo%20mark.svg", type: "image/svg+xml", width: null });
		expect(media.find((m) => m.path === "public/images/hero-shot.jpg")).toMatchObject({ width: 10, height: 20 });
	});

	test("refuses unknown types, content of another type, empty and oversized files", async () => {
		expect((await rejection(code.saveMedia(dir, "x.txt", svg, "text/plain"))).code).toBe("invalid");
		const mismatch = await rejection(code.saveMedia(dir, "x.jpg", png(1, 1), "image/jpeg"));
		expect(mismatch.message).toBe("The file isn't image/jpeg: its content is image/png.");
		expect((await rejection(code.saveMedia(dir, "x.png", new Uint8Array(), "image/png"))).code).toBe("invalid");
		const huge = new Uint8Array(MAX_IMAGE_BYTES + 1);
		huge.set(png(1, 1));
		expect((await rejection(code.saveMedia(dir, "x.png", huge, "image/png"))).code).toBe("too_large");
		await writeFile(path.join(dir, "public"), "a file in the way");
		expect((await rejection(code.saveMedia(dir, "x.png", png(1, 1), "image/png"))).message).toContain("in the way");
	});

	test("serves raw project files with their type, inside the project only", async () => {
		await code.saveMedia(dir, "clip.mp4", mp4, "video/mp4");
		const raw = await code.rawFile(dir, "public/videos/clip.mp4");
		expect(raw).toMatchObject({ path: "public/videos/clip.mp4", type: "video/mp4" });
		expect(new Uint8Array(await raw.file.arrayBuffer())).toEqual(mp4);
		await writeFile(path.join(dir, "app", "page.tsx"), "export default 1;");
		expect((await code.rawFile(dir, "app/page.tsx")).type).toBe("text/plain; charset=utf-8");
		for (const bad of ["../outside.png", ".vermilion/dev.json", "/etc/passwd"]) {
			expect(await rejection(code.rawFile(dir, bad))).toBeInstanceOf(CodePathError);
		}
		expect((await rejection(code.rawFile(dir, "public/none.png"))).code).toBe("not_found");
		expect((await rejection(code.rawFile(dir, "app"))).code).toBe("invalid");
	});

	test("prompt attachments are numbered on, typed by content, and read back by their path only", async () => {
		const first = await code.saveAttachments(dir, [png(2, 2), new TextEncoder().encode("not an image"), jpeg(3, 3)]);
		expect(first).toEqual([".vermilion/attachments/1.png", ".vermilion/attachments/2.jpg"]);
		expect(await code.saveAttachments(dir, [webpLossy(4, 4)])).toEqual([".vermilion/attachments/3.webp"]);
		expect((await readdir(path.join(dir, ".vermilion", "attachments"))).sort()).toEqual(["1.png", "2.jpg", "3.webp"]);

		expect(await code.readAttachment(dir, ".vermilion/attachments/2.jpg")).toEqual({ bytes: jpeg(3, 3), type: "image/jpeg" });
		expect((await code.readAttachment(dir, "./.vermilion\\attachments\\1.png")).type).toBe("image/png");
		expect((await rejection(code.readAttachment(dir, ".vermilion/attachments/9.png"))).code).toBe("not_found");
		for (const bad of [".vermilion/dev.json", ".vermilion/attachments/../dev.json", "public/images/x.png"]) {
			expect((await rejection(code.readAttachment(dir, bad))).code).toBe("invalid");
		}
	});
});
