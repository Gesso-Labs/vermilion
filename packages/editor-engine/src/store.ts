/* Tiny observable store and event emitter behind the public StudioApi (DOM-free, so it is unit-testable). */
import type { Store } from "./api";

export interface WritableStore<T> extends Store<T> {
	/** Replaces the snapshot; listeners run only when the new value is a different object. */
	set(next: T): void;
}

export function createStore<T>(initial: T): WritableStore<T> {
	let value = initial;
	const listeners = new Set<() => void>();
	return {
		getSnapshot: () => value,
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		set(next) {
			if (Object.is(next, value)) return;
			value = next;
			for (const listener of [...listeners]) listener();
		},
	};
}

export interface Emitter {
	on(listener: () => void): () => void;
	emit(): void;
}

export function createEmitter(): Emitter {
	const listeners = new Set<() => void>();
	return {
		on(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		emit() {
			for (const listener of [...listeners]) listener();
		},
	};
}

/** Structural equality for JSON-like values (snapshots keep the old reference when nothing changed). */
export function jsonEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => jsonEqual(v, b[i]));
	const ka = Object.keys(a);
	const kb = Object.keys(b);
	if (ka.length !== kb.length) return false;
	const ra = a as Record<string, unknown>;
	const rb = b as Record<string, unknown>;
	return ka.every((k) => Object.hasOwn(rb, k) && jsonEqual(ra[k], rb[k]));
}
