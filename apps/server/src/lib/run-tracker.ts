/**
 * What one conversation's agent is doing right now, from its event stream: the run's start, whether the transcript's
 * last item is still streaming (and since when), the tool calls the model is still writing, and when each tool call
 * started and ended. A tab that opens or reloads mid-run gets this with the transcript (which ends with what streams),
 * so its live block and counters match the tabs that watched the run from the start.
 */
import type { AgentEvent } from "@design-studio/agent-core";
import type { StateMessage, TranscriptItem } from "@design-studio/protocol";

type RunState = NonNullable<StateMessage["run"]>;
type Draft = RunState["drafts"][number];

/** Tool timings kept per conversation; older ones are dropped (their rows then show no duration). */
const MAX_TIMINGS = 2000;

export interface RunTracker {
	handle(event: AgentEvent): void;
	/** The run in progress, or undefined when idle. */
	run(): RunState | undefined;
	/** The transcript with the start and end times of the tool calls this tracker saw. */
	annotate(items: TranscriptItem[]): TranscriptItem[];
	/** A new chat: forgets everything. */
	clear(): void;
}

export function createRunTracker(now: () => number = Date.now): RunTracker {
	let run: { startedAt: number; quietSince: number; live: RunState["live"] } | undefined;
	const drafts = new Map<string, Draft>();
	const timings = new Map<string, { startedAt: number; endedAt?: number }>();

	function started(id: string): number {
		const known = timings.get(id);
		if (known) return known.startedAt;
		const at = now();
		timings.set(id, { startedAt: at });
		if (timings.size > MAX_TIMINGS) {
			const oldest = timings.keys().next().value;
			if (oldest !== undefined) timings.delete(oldest);
		}
		return at;
	}

	function handle(event: AgentEvent): void {
		switch (event.type) {
			case "run_start":
				run = { startedAt: now(), quietSince: now(), live: null };
				drafts.clear();
				return;
			case "run_end":
				run = undefined;
				drafts.clear();
				return;
			case "thinking_delta":
			case "text_delta": {
				const kind = event.type === "thinking_delta" ? "thinking" : "text";
				if (run && run.live?.kind !== kind) run.live = { kind, startedAt: now() };
				return;
			}
			case "assistant_end":
				if (run) run.live = null;
				return;
			case "tool_draft": {
				const startedAt = started(event.id);
				if (run) run.live = null;
				drafts.set(event.id, { id: event.id, name: event.name, args: event.args, lines: event.lines, startedAt });
				return;
			}
			case "tool_start":
				started(event.id);
				drafts.delete(event.id);
				if (run) run.live = null;
				return;
			case "tool_end": {
				const timing = timings.get(event.id);
				if (timing) timing.endedAt = now();
				if (run) run.quietSince = now();
				return;
			}
			default:
				return;
		}
	}

	function annotate(items: TranscriptItem[]): TranscriptItem[] {
		return items.map((item) => {
			const timing = item.kind === "tool" && item.id ? timings.get(item.id) : undefined;
			if (!timing) return item;
			const ended = timing.endedAt !== undefined && item.status !== "running";
			return { ...item, startedAt: timing.startedAt, ...(ended ? { endedAt: timing.endedAt } : {}) };
		});
	}

	return {
		handle,
		run: () => (run ? { ...run, drafts: [...drafts.values()] } : undefined),
		annotate,
		clear() {
			run = undefined;
			drafts.clear();
			timings.clear();
		},
	};
}
