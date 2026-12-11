import { afterAll, describe, expect, test } from "bun:test";
import { createBrowserInstaller, createDownloadMeter, createRenderer, isChromiumInstalled } from "../src/index.ts";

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

describe("preview browser installer", () => {
	test("reads the downloaded megabytes from the installer's progress lines", () => {
		const meter = createDownloadMeter();
		expect(meter("Downloading Chromium 140 (playwright build v1255)")).toBeNull();
		expect(meter("|■■■■      |  40% of 100 MiB")).toBe(40);
		expect(meter("|■■■■■■■■■■| 100% of 100 MiB")).toBe(100);
		// The next file (the headless shell) adds to the first.
		expect(meter("|■■        |  20% of 50 MiB")).toBe(110);
		expect(meter("Chromium downloaded to C:\\ms-playwright")).toBe(110);
	});

	test("installs once, reports progress, then ok; a failed install says why", async () => {
		let installed = false;
		let installedCalls = 0;
		const progress = `for (const p of [10, 60, 100]) console.log("|■| " + p + "% of 10 MiB")`;
		const installer = createBrowserInstaller({
			isInstalled: () => installed,
			command: [process.execPath, "-e", progress],
			onInstalled: () => installedCalls++,
		});
		expect(installer.status()).toEqual({ state: "missing", downloadedMb: null, error: null });
		expect(installer.install().state).toBe("installing");
		// A second click while it runs starts nothing new.
		expect(installer.install().state).toBe("installing");
		installed = true;
		await installer.settled();
		expect(installer.status()).toEqual({ state: "ok", downloadedMb: null, error: null });
		expect(installedCalls).toBe(1);

		// A render that finds no browser makes it "missing" again, whatever the files say.
		installer.markMissing();
		expect(installer.status().state).toBe("missing");

		const failing = createBrowserInstaller({
			isInstalled: () => false,
			command: [process.execPath, "-e", `console.error("Download failed: ECONNRESET"); process.exit(1)`],
		});
		failing.install();
		await failing.settled();
		expect(failing.status()).toEqual({ state: "failed", downloadedMb: null, error: "Download failed: ECONNRESET" });
	});
});
