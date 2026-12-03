/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { SaveState } from "../src/api";
import { createAutosaver, createThumbnailer, type Schedule } from "../src/project/save-queue";

/** A manual clock: `advance` runs the timers that came due, then lets promise callbacks settle. */
function fakeClock() {
	let now = 0;
	let nextId = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	const schedule: Schedule = (fn, ms) => {
		const id = ++nextId;
		timers.set(id, { at: now + ms, fn });
		return () => {
			timers.delete(id);
		};
	};
	async function advance(ms: number) {
		const end = now + ms;
		for (;;) {
			const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
			if (!due) break;
			timers.delete(due[0]);
			now = due[1].at;
			due[1].fn();
			await settle();
		}
		now = end;
		await settle();
	}
	return { schedule, advance, pending: () => timers.size };
}

async function settle() {
	for (let i = 0; i < 10; i++) await Promise.resolve();
}

/** A backend whose saves stay pending until the test resolves or rejects them. */
function fakeBackend() {
	const calls: { doc: string; resolve: () => void; reject: (err: Error) => void }[] = [];
	return {
		calls,
		save(doc: string) {
			const { promise, resolve, reject } = Promise.withResolvers<void>();
			calls.push({ doc, resolve, reject });
			return promise;
		},
	};
}

function setup() {
	const clock = fakeClock();
	const backend = fakeBackend();
	let doc = "v0";
	const states: SaveState[] = [];
	let error: string | null = null;
	const saver = createAutosaver({
		read: () => doc,
		save: backend.save,
		delay: 800,
		schedule: clock.schedule,
		onChange(state, err) {
			states.push(state);
			error = err;
		},
	});
	const edit = (next: string) => {
		doc = next;
		saver.changed();
	};
	return { clock, backend, saver, states, edit, error: () => error };
}

describe("createAutosaver", () => {
	test("saves the latest document once edits settle", async () => {
		const { clock, backend, edit, states } = setup();
		edit("v1");
		await clock.advance(500);
		edit("v2");
		await clock.advance(799);
		expect(backend.calls).toHaveLength(0);
		expect(states).toEqual(["unsaved"]);
		await clock.advance(1);
		expect(backend.calls.map((c) => c.doc)).toEqual(["v2"]);
		expect(states).toEqual(["unsaved", "saving"]);
		backend.calls[0]?.resolve();
		await settle();
		expect(states).toEqual(["unsaved", "saving", "saved"]);
	});

	test("never overlaps saves and saves the latest edits right after the running one", async () => {
		const { clock, backend, edit, states } = setup();
		edit("v1");
		await clock.advance(800);
		edit("v2");
		await clock.advance(800);
		edit("v3");
		await clock.advance(800);
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1"]);
		backend.calls[0]?.resolve();
		await settle();
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1", "v3"]);
		backend.calls[1]?.resolve();
		await settle();
		expect(backend.calls).toHaveLength(2);
		expect(states.at(-1)).toBe("saved");
	});

	test("shows a failed save and retries after the next edit", async () => {
		const { clock, backend, edit, states, error } = setup();
		edit("v1");
		await clock.advance(800);
		backend.calls[0]?.reject(new Error("Server offline"));
		await settle();
		expect(states.at(-1)).toBe("failed");
		expect(error()).toBe("Server offline");

		await clock.advance(60_000);
		expect(backend.calls).toHaveLength(1);

		edit("v2");
		expect(states.at(-1)).toBe("failed");
		await clock.advance(800);
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1", "v2"]);
		backend.calls[1]?.resolve();
		await settle();
		expect(states.at(-1)).toBe("saved");
		expect(error()).toBeNull();
	});

	test("a throwing read counts as a failed save", async () => {
		const clock = fakeClock();
		const states: SaveState[] = [];
		const saver = createAutosaver({
			read: () => {
				throw new Error("Serialization failed");
			},
			save: async () => {},
			delay: 800,
			schedule: clock.schedule,
			onChange: (state) => states.push(state),
		});
		saver.changed();
		await clock.advance(800);
		expect(states.at(-1)).toBe("failed");
	});

	test("flush saves at once and resolves when the save is done", async () => {
		const { clock, backend, saver, edit } = setup();
		edit("v1");
		let done = false;
		const flushed = saver.flush().then(() => {
			done = true;
		});
		await settle();
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1"]);
		expect(clock.pending()).toBe(0);
		expect(done).toBe(false);
		backend.calls[0]?.resolve();
		await flushed;
		expect(done).toBe(true);
	});

	test("flush waits for the running save, then saves newer edits", async () => {
		const { clock, backend, saver, edit } = setup();
		edit("v1");
		await clock.advance(800);
		edit("v2");
		const flushed = saver.flush();
		await settle();
		expect(backend.calls).toHaveLength(1);
		backend.calls[0]?.resolve();
		await settle();
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1", "v2"]);
		backend.calls[1]?.resolve();
		await flushed;
	});

	test("flush resolves without saving when nothing changed, and rejects when saving fails", async () => {
		const { backend, saver, edit, states } = setup();
		await saver.flush();
		expect(backend.calls).toHaveLength(0);

		edit("v1");
		const flushed = saver.flush();
		await settle();
		backend.calls[0]?.reject(new Error("Disk full"));
		await expect(flushed).rejects.toThrow("Disk full");
		expect(states.at(-1)).toBe("failed");
		expect(backend.calls).toHaveLength(1);
	});
});

describe("createThumbnailer", () => {
	function thumbSetup(render: () => Promise<Blob | null>) {
		const clock = fakeClock();
		let key = "a";
		const saved: Blob[] = [];
		const errors: unknown[] = [];
		const thumbs = createThumbnailer({
			delay: 3000,
			schedule: clock.schedule,
			key: () => key,
			render,
			save: async (png) => {
				saved.push(png);
			},
			onError: (err) => errors.push(err),
		});
		return {
			clock,
			thumbs,
			saved,
			errors,
			setKey(next: string) {
				key = next;
			},
		};
	}

	test("renders once edits settle and skips unchanged designs", async () => {
		let renders = 0;
		const { clock, thumbs, saved, setKey } = thumbSetup(async () => {
			renders++;
			return new Blob(["png"]);
		});
		thumbs.changed();
		await clock.advance(2000);
		thumbs.changed();
		await clock.advance(2999);
		expect(renders).toBe(0);
		await clock.advance(1);
		expect(renders).toBe(1);
		expect(saved).toHaveLength(1);

		thumbs.changed();
		await clock.advance(3000);
		expect(renders).toBe(1);

		setKey("b");
		thumbs.changed();
		await clock.advance(3000);
		expect(renders).toBe(2);
	});

	test("retries later when it can't render now, and after failures on the next edit", async () => {
		const results: (Blob | null | Error)[] = [null, new Error("Canvas tainted"), new Blob(["png"])];
		const { clock, thumbs, saved, errors } = thumbSetup(async () => {
			const next = results.shift() ?? null;
			if (next instanceof Error) throw next;
			return next;
		});
		thumbs.changed();
		await clock.advance(3000);
		expect(saved).toHaveLength(0);
		await clock.advance(3000);
		expect(errors).toHaveLength(1);
		await clock.advance(30_000);
		expect(saved).toHaveLength(0);
		thumbs.changed();
		await clock.advance(3000);
		expect(saved).toHaveLength(1);
	});
});

describe("autosaver with thumbnails (project mode wiring)", () => {
	test("thumbnails only show saved content, never edits a failed save left behind", async () => {
		const clock = fakeClock();
		const backend = fakeBackend();
		let live = "v0";
		let savedDoc: string | null = "v0";
		const rendered: string[] = [];
		const thumbs = createThumbnailer({
			delay: 3000,
			schedule: clock.schedule,
			key: () => (live === savedDoc ? savedDoc : null),
			render: async () => {
				rendered.push(live);
				return new Blob([live]);
			},
			save: async () => {},
			onError: () => {},
		});
		const saver = createAutosaver({
			read: () => live,
			save: backend.save,
			delay: 800,
			schedule: clock.schedule,
			onChange: () => {},
			onSaved(doc) {
				savedDoc = doc;
				thumbs.changed();
			},
		});
		const edit = (next: string) => {
			live = next;
			saver.changed();
		};

		edit("v1");
		await clock.advance(800);
		backend.calls[0]?.reject(new Error("conflict"));
		await clock.advance(10_000);
		expect(rendered).toEqual([]);

		edit("v2");
		await clock.advance(800);
		backend.calls[1]?.resolve();
		// Edited again before the thumbnail rendered: v3 isn't saved yet, so nothing renders.
		edit("v3");
		await clock.advance(3000);
		expect(rendered).toEqual([]);
		expect(backend.calls.map((c) => c.doc)).toEqual(["v1", "v2", "v3"]);
		backend.calls[2]?.resolve();
		await settle();
		await clock.advance(3000);
		expect(rendered).toEqual(["v3"]);
	});
});
