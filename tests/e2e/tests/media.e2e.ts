import { deflateSync } from "node:zlib";
import { expect, prepare, projectPath, test } from "./fixtures.ts";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

function crc32(bytes: Buffer): number {
	let c = 0xffffffff;
	for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body));
	return Buffer.concat([length, body, crc]);
}

/** A solid grey RGB PNG of `width` × `height`. */
function png(width: number, height: number): Buffer {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
	const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)]);
	const pixels = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

test("media uploaded in the Code view lands in public/images, shows in the tree and opens in the image viewer", async ({
	page,
	api,
	serverUrl,
}) => {
	// Opening the project starts its dev server (bun install): the Code view works meanwhile.
	test.slow();
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	// The agent socket carries the project's live file changes.
	await prepare(page, serverUrl, true, { agentSocket: true });
	const project = await api.createWebsite("Media", "blank");

	await page.goto(projectPath(project));
	await page.getByRole("radio", { name: "Code" }).click();
	await expect(page.getByTestId("code-view")).toHaveAttribute("data-active", "true");
	const files = page.getByTestId("site-files");
	await expect(files.locator('[data-path="app/page.tsx"]')).toBeVisible();
	await expect(page.locator('[data-summary="Media"] dd')).toHaveText("0");

	// Not an image or video: refused before uploading, with the reason inline.
	const input = page.getByTestId("media-input");
	await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
	const uploads = page.getByTestId("media-uploads");
	await expect(uploads.locator('[data-state="error"]')).toContainText("Not an image or video");

	// A PNG: uploaded into public/images, listed with its size, and in the tree (its folders opened).
	await input.setInputFiles({ name: "swatch.png", mimeType: "image/png", buffer: png(40, 30) });
	const done = uploads.locator('[data-state="done"]');
	await expect(done).toContainText("public/images/swatch.png");
	const row = files.locator('[data-path="public/images/swatch.png"]');
	await expect(row).toBeVisible({ timeout: 15_000 });
	await expect(row).toBeEnabled();
	await expect(page.locator('[data-summary="Media"] dd')).toHaveText("1");

	// Opened: the image viewer instead of the editor, with the image's dimensions.
	await row.click();
	await expect(page.getByTestId("code-path")).toHaveText(/swatch\.png$/);
	const viewer = page.getByTestId("media-viewer");
	await expect(viewer).toHaveAttribute("data-kind", "image");
	await expect(viewer.locator("img")).toHaveJSProperty("naturalWidth", 40);
	await expect(page.getByTestId("media-facts")).toContainText("40 × 30");

	// "Use in the site" puts a prompt in the agent's composer, unsent.
	await done.getByTestId("use-media").click();
	await expect(page.locator("#agentInput")).toHaveValue("Use public/images/swatch.png in the site, where it fits best.");

	// The summary's Media filters the tree to the media folders.
	await page.locator('[data-summary="Media"]').getByRole("button", { name: "Media" }).click();
	await expect(page.getByTestId("media-filter")).toBeVisible();
	await expect(files.locator('[data-path="app/page.tsx"]')).toHaveCount(0);
	await expect(row).toBeVisible();
	await page.getByTestId("media-filter").getByRole("button", { name: "Show all" }).click();
	await expect(files.locator('[data-path="app/page.tsx"]')).toBeVisible();

	expect(errors, "page errors").toEqual([]);
});
