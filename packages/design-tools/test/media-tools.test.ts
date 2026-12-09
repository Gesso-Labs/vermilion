import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCodeProjects } from "@design-studio/code-projects";
import type { Renderer } from "@design-studio/renderer";
import { MediaFile, type Project } from "@design-studio/workspace";
import sharp from "sharp";
import { createToolExecutor, type OpenProject } from "../src/server/index.ts";

const FAKE_ADD = path.join(import.meta.dir, "..", "..", "code-projects", "test", "fixtures", "fake-add.ts");
const code = createCodeProjects({
	addCommand: (packages, dev) => [process.execPath, FAKE_ADD, ...(dev ? ["--dev"] : []), ...packages],
});
const renderer: Renderer = {
	screenshot: async () => {
		throw new Error("Not used by these tests.");
	},
	close: async () => {},
};

const WEBP = new Uint8Array(
	await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#c00" } })
		.webp()
		.toBuffer(),
);
const JPEG = new Uint8Array(
	await sharp({ create: { width: 640, height: 960, channels: 3, background: "#0c0" } })
		.jpeg()
		.toBuffer(),
);
const PNG = new Uint8Array(
	await sharp({ create: { width: 64, height: 32, channels: 4, background: "#00c" } })
		.png()
		.toBuffer(),
);
const MP4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypisom"), 0, 0, 2, 0, ...new TextEncoder().encode("isommp41")]);

// Stands in for the web: a product photo, a video served as octet-stream, a page and a "photo" that is HTML.
const web = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	fetch(req) {
		switch (new URL(req.url).pathname) {
			case "/photos/Sneaker%20Side.jpg":
				return new Response(JPEG, { headers: { "Content-Type": "image/jpeg" } });
			case "/media/hero-loop":
				return new Response(MP4, { headers: { "Content-Type": "application/octet-stream" } });
			case "/product":
				return new Response("<html><head><title>Shoe</title></head><body>No images</body></html>", {
					headers: { "Content-Type": "text/html" },
				});
			case "/blocked.jpg":
				return new Response("<html>Access denied</html>", { headers: { "Content-Type": "image/jpeg" } });
			default:
				return new Response("Not found", { status: 404 });
		}
	},
});
afterAll(() => web.stop(true));

function project(id: string): Project {
	return {
		id,
		workspaceId: "ws",
		name: id,
		type: "website",
		size: null,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		openedAt: null,
		thumbnailVersion: 0,
	};
}

describe("media and package tools", () => {
	let temp: string;
	let dir: string;
	let changed: number;
	let run: (name: string, args?: unknown) => Promise<{ text: string; details?: unknown }>;

	beforeEach(async () => {
		temp = await mkdtemp(path.join(tmpdir(), "vermilion-media-tools-"));
		dir = path.join(temp, "site");
		await Bun.write(path.join(dir, "package.json"), JSON.stringify({ name: "site" }));
		changed = 0;
		const open: OpenProject = { project: project("site"), dir };
		const execute = createToolExecutor({
			callStudio: async () => ({ text: "" }),
			openProject: async () => open,
			code,
			renderer,
			onFilesChanged: () => changed++,
		});
		run = (name, args = {}) => execute(name, args, undefined);
	});
	afterEach(async () => {
		await code.dev.stopAll();
		await rm(temp, { recursive: true, force: true });
	});

	test("code_add_media saves a data URL image with its real size and a next/image snippet", async () => {
		const out = await run("code_add_media", { source: `data:image/webp;base64,${Buffer.from(WEBP).toString("base64")}`, name: "Hero" });
		expect(out.text).toStartWith("Saved /images/hero.webp (public/images/hero.webp; image/webp, 1200×800,");
		expect(out.text).toContain('<Image src="/images/hero.webp" width={1200} height={800} alt="…" />');
		expect(new Uint8Array(await readFile(path.join(dir, "public", "images", "hero.webp")))).toEqual(WEBP);
		expect(changed).toBe(1);
		await expect(run("code_add_media", { source: "data:video/mp4;base64,AAAA" })).rejects.toThrow("Only image data URLs");
	});

	test("code_add_media downloads images and videos, typed by their content, named after the URL", async () => {
		const photo = await run("code_add_media", { source: `${web.url}photos/Sneaker%20Side.jpg?width=1500` });
		expect(photo.details).toMatchObject({ path: "public/images/sneaker-side.jpg", width: 640, height: 960 });
		const clip = await run("code_add_media", { source: `${web.url}media/hero-loop` });
		expect(clip.details).toMatchObject({ path: "public/videos/hero-loop.mp4", kind: "video", type: "video/mp4" });
		expect(clip.text).toContain('<video autoPlay muted loop playsInline preload="metadata" poster="…"><source src="/videos/hero-loop.mp4"');

		await expect(run("code_add_media", { source: `${web.url}product` })).rejects.toThrow("Use find_product_images");
		await expect(run("code_add_media", { source: `${web.url}blocked.jpg` })).rejects.toThrow("The file isn't image/jpeg.");
		await expect(run("code_add_media", { source: `${web.url}missing.png` })).rejects.toThrow("failed with HTTP 404");
	});

	test("code_add_media places prompt attachments and generated files; videos only come from URLs", async () => {
		const [attachment] = await code.saveAttachments(dir, [PNG]);
		const placed = await run("code_add_media", { source: attachment, name: "Team photo" });
		expect(placed.details).toMatchObject({ path: "public/images/team-photo.png", width: 64, height: 32 });

		const generated = path.join(temp, "generated.png");
		await writeFile(generated, PNG);
		expect((await run("code_add_media", { source: generated })).details).toMatchObject({ path: "public/images/generated.png" });
		const localVideo = path.join(temp, "clip.mp4");
		await writeFile(localVideo, MP4);
		await expect(run("code_add_media", { source: localVideo })).rejects.toThrow("videos can only be added from a URL");
		await expect(run("code_add_media", { source: ".vermilion/attachments/../dev.json" })).rejects.toThrow("isn't an attachment path");
	});

	test("code_list_media lists every image and video under public/", async () => {
		expect((await run("code_list_media")).text).toBe("The site has no images or videos in public/ yet. Add them with code_add_media.");
		await code.saveMedia(dir, "intro.mp4", MP4, "video/mp4", "user");
		await code.saveMedia(dir, "logo.png", PNG, "image/png", "user");
		const out = await run("code_list_media");
		expect(out.text).toBe(
			[
				"2 files (public/ is served at /):",
				`- /images/logo.png (public/images/logo.png; image/png, 64×32, ${PNG.length} B)`,
				`- /videos/intro.mp4 (public/videos/intro.mp4; video/mp4, ${MP4.length} B)`,
			].join("\n"),
		);
		expect(
			MediaFile.array()
				.parse(out.details)
				.map((m) => m.url),
		).toEqual(["/images/logo.png", "/videos/intro.mp4"]);
	});

	test("code_add_package adds validated packages and reports their versions", async () => {
		expect((await run("code_add_package", { packages: ["motion", "gsap@^3.12"] })).text).toBe("Added motion@^1.0.0, gsap@^3.12.");
		expect((await run("code_add_package", { packages: ["@types/three"], dev: true })).text).toBe(
			"Added @types/three@^1.0.0 as devDependencies.",
		);
		expect(JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"))).toMatchObject({
			dependencies: { motion: "^1.0.0", gsap: "^3.12" },
			devDependencies: { "@types/three": "^1.0.0" },
		});
		expect(changed).toBe(2);
		await expect(run("code_add_package", { packages: ["file:../evil"] })).rejects.toThrow("Invalid arguments for code_add_package");
		await expect(run("code_add_package", { packages: Array.from({ length: 9 }, (_, i) => `p${i}`) })).rejects.toThrow(
			"Invalid arguments for code_add_package",
		);
	});

	test("find_product_images works in code projects", async () => {
		await expect(run("find_product_images", { page_url: `${web.url}product` })).rejects.toThrow("No usable images found");
	});
});
