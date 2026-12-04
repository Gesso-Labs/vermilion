import { afterAll, describe, expect, test } from "bun:test";
import { createRenderer, isChromiumInstalled } from "../src/index.ts";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const pngSize = (png: Uint8Array) => {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
};

describe.skipIf(!isChromiumInstalled())("renderer (Chromium)", () => {
	const server = Bun.serve({
		port: 0,
		fetch: (req) =>
			new URL(req.url).pathname === "/"
				? new Response(
						`<!doctype html><body style="margin:0;height:3000px;background:#123"><script>console.error("boom")</script></body>`,
						{ headers: { "content-type": "text/html" } },
					)
				: new Response("missing", { status: 404 }),
	});
	const renderer = createRenderer();
	afterAll(async () => {
		await renderer.close();
		server.stop(true);
	});

	test("screenshots the viewport with the status and console errors", async () => {
		const shot = await renderer.screenshot(server.url.href, { width: 390, height: 700 });
		expect([...shot.png.slice(0, 4)]).toEqual(PNG_SIGNATURE);
		expect(pngSize(shot.png)).toEqual({ width: 390, height: 700 });
		expect(shot.status).toBe(200);
		expect(shot.consoleErrors).toEqual(["boom"]);
	}, 60_000);

	test("captures the full page at a smaller scale and reports 404s", async () => {
		const full = await renderer.screenshot(server.url.href, { width: 800, height: 600, fullPage: true, scale: 0.5 });
		expect(pngSize(full.png)).toEqual({ width: 400, height: 1500 });
		const missing = await renderer.screenshot(new URL("/nope", server.url).href, { width: 800 });
		expect(missing.status).toBe(404);
	}, 60_000);
});
