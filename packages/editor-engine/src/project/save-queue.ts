/* Debounced, non-overlapping saving and idle thumbnail rendering for open projects (DOM-free, unit-tested). */
import type { SaveState } from "../api";

/** Runs `fn` after `ms`; returns a function that cancels it. Injectable so tests can drive time. */
export type Schedule = (fn: () => void, ms: number) => () => void;

export const timerSchedule: Schedule = (fn, ms) => {
	const id = setTimeout(fn, ms);
	return () => clearTimeout(id);
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err)) || "Unknown error";

export interface AutosaverOptions<T> {
	/** Builds the document to save (called when a save starts, so it always sends the latest edits). */
	read(): T;
	save(document: T): Promise<void>;
	/** Quiet time after the last change before saving. */
	delay: number;
	schedule?: Schedule;
	/** Called whenever the state or the error changes. */
	onChange(state: SaveState, error: string | null): void;
	/** Called after each successful save with the document that was saved. */
	onSaved?(document: T): void;
}

export interface Autosaver {
	/** Records an edit: saves `delay` ms after the last one. */
	changed(): void;
	/** Saves now if anything is unsaved (waiting for a save in flight first); rejects when saving fails. */
	flush(): Promise<void>;
	/** Stops the pending timer (the page is going away or the project closed). */
	dispose(): void;
}

/**
 * Saves at most one document at a time. Edits during a save are saved right after it (the latest
 * state only); a failed save shows "failed" and is retried after the next edit (or by `flush`).
 */
export function createAutosaver<T>(options: AutosaverOptions<T>): Autosaver {
	const schedule = options.schedule ?? timerSchedule;
	let state: SaveState = "saved";
	let error: string | null = null;
	/** Edits not included in a finished or running save. */
	let dirty = false;
	/** The debounce fired while a save was running: save again as soon as it ends. */
	let queued = false;
	let cancelTimer: (() => void) | null = null;
	let inFlight: Promise<void> | null = null;

	const set = (nextState: SaveState, nextError: string | null) => {
		if (nextState === state && nextError === error) return;
		state = nextState;
		error = nextError;
		options.onChange(state, error);
	};

	const stopTimer = () => {
		cancelTimer?.();
		cancelTimer = null;
	};

	function run(): Promise<void> {
		stopTimer();
		dirty = false;
		queued = false;
		set("saving", error);
		// Async so a throwing `read` becomes a failed save like a rejected `save`.
		const save = (async () => {
			const doc = options.read();
			await options.save(doc);
			return doc;
		})();
		const attempt = save.then(
			(doc) => {
				inFlight = null;
				options.onSaved?.(doc);
				if (!dirty) {
					set("saved", null);
					return;
				}
				set("unsaved", null);
				if (queued) run().catch(() => {}); // reported through the state
			},
			(err: unknown) => {
				inFlight = null;
				dirty = true;
				queued = false;
				set("failed", errorMessage(err));
				throw err;
			},
		);
		inFlight = attempt;
		return attempt;
	}

	const fire = () => {
		cancelTimer = null;
		if (inFlight) queued = true;
		else if (dirty) run().catch(() => {}); // reported through the state
	};

	return {
		changed() {
			dirty = true;
			if (state === "saved") set("unsaved", error);
			stopTimer();
			cancelTimer = schedule(fire, options.delay);
		},
		async flush() {
			stopTimer();
			for (;;) {
				if (inFlight) {
					// A failed save leaves the edits dirty, so the loop retries them once below.
					await inFlight.catch(() => {});
					continue;
				}
				if (!dirty) return;
				await run();
			}
		},
		dispose: stopTimer,
	};
}

export interface ThumbnailerOptions {
	/** Quiet time after the last change before rendering. */
	delay: number;
	schedule?: Schedule;
	/**
	 * Identifies the design to render (its HTML); no thumbnail is rendered twice for the same key.
	 * Null when there is nothing to render now (e.g. the design differs from what was saved).
	 */
	key(): string | null;
	/** Renders the thumbnail, or resolves null when it can't right now (it is retried after `delay`). */
	render(): Promise<Blob | null>;
	save(png: Blob): Promise<void>;
	onError(err: unknown): void;
}

export interface Thumbnailer {
	/** Records an edit: renders `delay` ms after the last one. */
	changed(): void;
	dispose(): void;
}

/** Renders and stores a thumbnail once edits settle; one render at a time, skipped when nothing changed. */
export function createThumbnailer(options: ThumbnailerOptions): Thumbnailer {
	const schedule = options.schedule ?? timerSchedule;
	let lastKey: string | null = null;
	let cancelTimer: (() => void) | null = null;
	let running = false;
	/** Edits arrived while rendering: check again once it ends. */
	let again = false;

	const arm = () => {
		cancelTimer?.();
		cancelTimer = schedule(fire, options.delay);
	};

	async function fire() {
		cancelTimer = null;
		if (running) {
			again = true;
			return;
		}
		const key = options.key();
		if (key === null || key === lastKey) return;
		running = true;
		try {
			const png = await options.render();
			if (png) {
				await options.save(png);
				lastKey = key;
			} else again = true;
		} catch (err) {
			options.onError(err);
		} finally {
			running = false;
		}
		if (again) {
			again = false;
			if (!cancelTimer) arm();
		}
	}

	return {
		changed: arm,
		dispose() {
			cancelTimer?.();
			cancelTimer = null;
		},
	};
}
