import { describe, expect, test } from "bun:test";
import type { OpenProject } from "@design-studio/design-tools/server";
import type { ScreenshotOptions } from "@design-studio/renderer";
import type { DevServer } from "@design-studio/workspace";
import { createThumbnailer } from "../src/lib/thumbnails.ts";

const open = (id: string): OpenProject => ({
	dir: `/ws/${id}`,
	project: {
		id,
		workspaceId: "ws",
		name: id,
		type: "website",
		size: null,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		openedAt: null,
		thumbnailVersion: 0,
	},
});

const server = (state: DevServer["state"], port = 4500): DevServer => ({
	state,
	url: state === "running" ? `http://127.0.0.1:${port}` : null,
	error: null,
	log: [],
});

function setup(options: { status?: number; failWrite?: boolean } = {}) {
	const states = new Map<string, DevServer>();
	const listeners = new Map<string, (s: DevServer) => void>();
	const shots: { url: string; options: ScreenshotOptions }[] = [];
	const written: string[] = [];
	const logs: string[] = [];
	const thumbnails = createThumbnailer({
		dev: {
			status: (dir) => states.get(dir) ?? server("stopped"),
			subscribe: (dir, listener) => {
				listeners.set(dir, listener);
				return () => listeners.delete(dir);
			},
		},
		renderer: {
			screenshot: async (url, opts) => {
				shots.push({ url, options: opts });
				return { png: new Uint8Array([1]), status: options.status ?? 200, consoleErrors: [] };
			},
		},
		writeThumbnail: async (workspaceId, projectId) => {
			if (options.failWrite) throw new Error("disk full");
			written.push(`${workspaceId}/${projectId}`);
		},
		log: (line) => logs.push(line),
	});
	const setState = (dir: string, s: DevServer) => {
		states.set(dir, s);
		listeners.get(dir)?.(s);
	};
	return { thumbnails, setState, shots, written, logs, listeners };
}

describe("website thumbnails", () => {
	test("render the home page at 1440×900 into 640px when the dev server becomes running", async () => {
		const { thumbnails, setState, shots, written } = setup();
		thumbnails.watch(open("site"));
		setState("/ws/site", server("installing"));
		setState("/ws/site", server("running"));
		setState("/ws/site", server("running"));
		await thumbnails.idle();
		expect(shots).toEqual([{ url: "http://127.0.0.1:4500/", options: { width: 1440, height: 900, scale: 640 / 1440 } }]);
		expect(written).toEqual(["ws/site"]);
	});

	test("render the projects an agent run changed once the run ends, only while their dev server runs", async () => {
		const { thumbnails, setState, written } = setup();
		setState("/ws/a", server("running"));
		thumbnails.changed(open("a"));
		thumbnails.changed(open("a"));
		thumbnails.changed(open("b"));
		expect(written).toEqual([]);
		thumbnails.runEnded();
		await thumbnails.idle();
		expect(written).toEqual(["ws/a"]);
		thumbnails.runEnded();
		await thumbnails.idle();
		expect(written).toEqual(["ws/a"]);
	});

	test("a render asked for during another renders once more afterwards", async () => {
		const { thumbnails, setState, written } = setup();
		setState("/ws/a", server("running"));
		thumbnails.changed(open("a"));
		thumbnails.runEnded();
		thumbnails.changed(open("a"));
		thumbnails.runEnded();
		thumbnails.changed(open("a"));
		thumbnails.runEnded();
		await thumbnails.idle();
		expect(written).toEqual(["ws/a", "ws/a"]);
	});

	test("failures are logged, never thrown", async () => {
		for (const [options, reason] of [
			[{ status: 500 }, "the home page answered HTTP 500"],
			[{ failWrite: true }, "disk full"],
		] as const) {
			const { thumbnails, setState, written, logs } = setup(options);
			setState("/ws/a", server("running"));
			thumbnails.changed(open("a"));
			thumbnails.runEnded();
			await thumbnails.idle();
			expect(written).toEqual([]);
			expect(logs).toEqual([`Couldn't update the thumbnail of "a": ${reason}`]);
		}
	});

	test("dispose stops watching", () => {
		const { thumbnails, listeners } = setup();
		thumbnails.watch(open("a"));
		thumbnails.watch(open("a"));
		expect(listeners.size).toBe(1);
		thumbnails.dispose();
		expect(listeners.size).toBe(0);
	});
});
