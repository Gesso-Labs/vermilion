/**
 * An async iterable fed by `push`: the streaming input of a long-lived SDK query. Each pushed prompt is delivered to
 * the running CLI, which starts a turn or folds it into the turn in progress (steering).
 */
export class InputQueue<T> implements AsyncIterable<T> {
	private readonly items: T[] = [];
	private wake: (() => void) | null = null;
	private closed = false;

	push(item: T): void {
		if (this.closed) throw new Error("The input queue is closed.");
		this.items.push(item);
		this.wake?.();
	}

	/** Ends the iteration once the queued items are consumed. */
	close(): void {
		this.closed = true;
		this.wake?.();
	}

	async *[Symbol.asyncIterator](): AsyncIterator<T> {
		while (true) {
			const item = this.items.shift();
			if (item !== undefined) {
				yield item;
				continue;
			}
			if (this.closed) return;
			const { promise, resolve } = Promise.withResolvers<void>();
			this.wake = resolve;
			await promise;
			this.wake = null;
		}
	}
}
