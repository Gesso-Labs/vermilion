/* Design Studio: the agent panel. A chat UI connected over WebSocket to the agent server
   (apps/server), which runs the chosen agent's session; the agent's design_* tool calls come back here
   and run against the live document (in agent-only mode they are refused: the project has no canvas).
   Every message is validated with @design-studio/protocol (see agent-socket.ts). The connection and
   agent state live in agentStore (StudioApi.agent); this module renders them and the chat.

   Layout: the chat is a list of turns. A turn is the user's message, then the agent's work: consecutive tool
   calls and thinking collapse into one activity group (a live one-line summary, a disclosure with compact rows,
   a thumbnail strip for screenshots), and assistant text sits between groups. Outside agents (Claude Code, Cursor,
   … connected over MCP) get turns of their own, headed with their name, grouped the same way. The header (agent,
   model and effort) is React (apps/web AgentPanel.tsx); this module owns the log and the composer. */
import {
	type ClientMessage,
	type ExternalActivity,
	ImageData,
	PROTOCOL_VERSION,
	type ServerMessage,
	type StateMessage,
	type TranscriptItem,
} from "@design-studio/protocol";
import type { AgentSnapshot, StartOptions } from "../api";
import { brandContext, brandStore } from "../brand";
import { S } from "../engine/core";
import { liveEvents } from "../live-events";
import { answerToolCall, studioMode } from "../mode";
import { openAgentSettings } from "../shell-events";
import {
	activitySummary,
	baseName,
	changedFiles,
	designEdits,
	formatClock,
	formatCost,
	formatDuration,
	formatElapsed,
	latestSentence,
	openFailures,
	type StepInfo,
	type StepStatus,
	stepArg,
	stepVerb,
	thinkingLabel,
} from "./activity";
import { type AgentSocket, createAgentSocket, type OpenSocket, type ProjectRef } from "./agent-socket";
import { agentStore, agentUrlOverride } from "./agent-store";
import type { ToolImage } from "./agent-tools";

/** What the panel takes from StartOptions. */
export type AgentPanelOptions = Pick<StartOptions, "projectRef" | "promptContext" | "agentUrl">;

declare module "../engine/core" {
	interface Studio {
		/** Shows or hides the agent panel (default: toggles it) and remembers the choice. */
		toggleAgentPanel(open?: boolean): void;
		initAgentPanel(options?: AgentPanelOptions): void;
		/** Sends a message to the agent server; false when it isn't connected. */
		sendToAgent(msg: ClientMessage): boolean;
		/**
		 * Sends a prompt as if typed in the panel (studio + brand context, attachments). It waits in the
		 * composer and goes out by itself once an agent is connected and ready.
		 */
		promptAgent(text: string, images?: ImageData[]): void;
	}
}

/** Sends a validated-by-type message to the agent server; false while disconnected. */
const post = (msg: ClientMessage) => socket?.send(msg) ?? false;

// ---------- Panel state ----------

/** An image attached to the next prompt; `url` is the data URL used for the preview. */
interface Attachment extends ToolImage {
	url: string;
}

/** An image shown as a thumbnail (attachments, screenshots) that opens in the lightbox. */
interface Shot {
	src: string;
	caption: string;
}

/** One tool call: a compact row in its activity group. */
interface Step extends StepInfo {
	/** When it started; null when restored from a transcript (no timing). */
	startedAt: number | null;
	endedAt: number | null;
	row: HTMLDivElement;
	verb: HTMLSpanElement;
	arg: HTMLSpanElement;
	time: HTMLSpanElement;
	detail: HTMLDivElement;
	group: Group;
	/** The model is still writing this call (tool_draft); `lines` is how long its text argument has grown. */
	draft: boolean;
	lines: number;
}

/** One thinking block: a "Thought for 12 s" row in its activity group. */
interface Thought {
	text: string;
	startedAt: number | null;
	endedAt: number | null;
	live: boolean;
	row: HTMLDivElement;
	label: HTMLSpanElement;
	/** The thought's latest sentence, under its label once it ended. */
	preview: HTMLSpanElement;
	head: HTMLButtonElement;
	body: HTMLDivElement;
	raf: number;
}

/** Consecutive tool calls and thinking of one turn, until the agent writes text. */
interface Group {
	el: HTMLDivElement;
	head: HTMLButtonElement;
	summary: HTMLSpanElement;
	/** "1 failed", in the error color; clicking it opens the group at the failure. */
	failed: HTMLSpanElement;
	time: HTMLSpanElement;
	/** A group of thinking only: the latest sentence of its thought, under the header. */
	sub: HTMLDivElement;
	body: HTMLDivElement;
	shotsEl: HTMLDivElement;
	steps: Step[];
	thoughts: Thought[];
	shots: Shot[];
	open: boolean;
	anim: Animation | null;
}

/** Assistant text receiving streamed deltas. */
interface TextBlock {
	body: HTMLDivElement;
	text: string;
	raf: number;
}

/** The block currently receiving streamed deltas. */
type Stream = { kind: "text"; block: TextBlock } | { kind: "thinking"; thought: Thought };

/** The run in progress (from run_start), for its footer. */
interface Run {
	startedAt: number;
	/** The design before the run (canvas), for Revert. */
	snapshot: string | null;
	steps: Step[];
}

interface PanelElements {
	panel: HTMLElement;
	log: HTMLElement;
	feed: HTMLDivElement;
	jump: HTMLButtonElement;
	input: HTMLTextAreaElement;
	send: HTMLButtonElement;
	steer: HTMLElement;
	attach: HTMLButtonElement;
	newChat: HTMLButtonElement;
	conn: HTMLElement;
	context: HTMLElement;
	attachments: HTMLElement;
	offline: HTMLElement;
	offlineText: HTMLElement;
	visionWarning: HTMLElement;
	live: LiveLine;
	empty: HTMLDivElement;
	noAgent: HTMLDivElement;
}

const DEFAULT_AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL || "ws://localhost:4317/ws";
/** The agent server URL (DEFAULT_AGENT_URL unless overridden with ?agentUrl=…); set by initAgentPanel. */
let agentUrl = DEFAULT_AGENT_URL;
let everConnected = false;
/** Why the panel can't chat right now (shown while not online). */
let offlineMessage = "Connecting to the agent server…";
const DESIGN_SUGGESTIONS = [
	"Design an Instagram post (1080×1080) launching the Nike React Gato: bold, sporty, premium.",
	"Critique this design, then apply your top 3 improvements.",
	"Make the current design feel more premium without changing the copy.",
	'Create a YouTube thumbnail: "I tested 10 indoor football shoes".',
];
const WEBSITE_SUGGESTIONS = [
	"Rewrite the hero for a project management app for small teams: clear, confident, no jargon.",
	"Add a pricing page with three plans and a feature comparison table.",
	"Check the site at mobile width and fix anything that looks cramped or broken.",
	"Give the site a warmer, more premium look without changing the copy.",
];
const APP_SUGGESTIONS = [
	"Add an Invoices screen with a searchable table and a detail page, linked from the sidebar.",
	"Turn this into a booking app for a bike rental shop: bikes, rentals and customers.",
	"Add empty, loading and error states to every list, and check them at mobile width.",
	"Give the app a calmer, more premium look without changing what it does.",
];
/** The open project's type (agent-only mode); picks the empty state's suggestions. */
let projectType: ProjectRef["type"] | null = null;
/** Glyphs the shared icon set doesn't have (Lucide arrow-up; a filled stop square). */
const GLYPHS = {
	send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
	stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>',
};
const EASE = "cubic-bezier(0.2, 0, 0, 1)";
/** The textarea grows up to about eight lines. */
const INPUT_MAX_HEIGHT = 176;

let socket: AgentSocket | null = null;
/** Agent-only mode: the shell's extra prompt context (StartOptions.promptContext). */
let promptContext: (() => string) | undefined;
/** The element whose `agent-open` class shows the panel (#agentPanel's parent). */
let host: HTMLElement;
let agentOnly = false;
let busy = false;
/** A prompt from `S.promptAgent` waits in the composer until an agent is ready. */
let autoSend = false;
/** The snapshot the panel last rendered. */
let shown: AgentSnapshot | null = null;
let includeSelection = true;
let attachments: Attachment[] = [];
/** The turn receiving the agent's output (the last one). */
let turn: HTMLDivElement | null = null;
/** The activity group receiving tool calls and thinking; null after text (the next call starts a new group). */
let group: Group | null = null;
let stream: Stream | null = null;
let run: Run | null = null;
const steps = new Map<string | undefined, Step>();
/**
 * Since when the agent has done nothing visible (the run started or its latest step ended), for the live line's
 * counter: thinking between two steps counts from there, so the counter doesn't restart with each thought.
 */
let quietSince = 0;
/** Tool calls in the current turn, for the group header's "4:12 · 19 steps". */
let turnSteps = 0;
/** The live line's thought preview shows the whole thought. */
let liveThoughtOpen = false;
/** The group whose header shows the run clock. */
let clockGroup: Group | null = null;
let ticker = 0;
/**
 * Keep the log scrolled to the bottom as content arrives. Only the user's own scrolling up (wheel, touch, keys, the
 * scrollbar) clears it, never a layout change; scrolling back to the bottom sets it again.
 */
let stick = true;
/** Until when following pauses: the user expanded or collapsed something, which shouldn't move it from under them. */
let holdFollowUntil = 0;
// Assigned by initAgentPanel before anything else in this module runs.
let el: PanelElements;

const errorMessage = (err: unknown) => (err instanceof Error && err.message) || String(err);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function glyph(name: keyof typeof GLYPHS, size: number) {
	return S.h("span", {
		class: "icon",
		html:
			`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
			`stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name]}</svg>`,
	});
}

// ---------- Markdown (small, safe subset) ----------
function inline(s: string) {
	return s
		.replace(/`([^`]+)`/g, "<code>$1</code>")
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
		.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function markdown(src: string) {
	const codeBlocks: string[] = [];
	const text = S.escapeHtml(src).replace(/```[\w-]*\n?([\s\S]*?)(```|$)/g, (_, code: string) => {
		codeBlocks.push(`<pre><code>${code}</code></pre>`);
		return `\u0000${codeBlocks.length - 1}\u0000`;
	});
	const out: string[] = [];
	let list: "ul" | "ol" | null = null;
	let para: string[] = [];
	const flushPara = () => {
		if (para.length) out.push(`<p>${inline(para.join("<br>"))}</p>`);
		para = [];
	};
	const closeList = () => {
		if (list) out.push(`</${list}>`);
		list = null;
	};
	for (const line of text.split("\n")) {
		// biome-ignore lint/suspicious/noControlCharactersInRegex: NUL sentinels mark code-block placeholders inserted above
		const code = /^\u0000(\d+)\u0000$/.exec(line.trim());
		const heading = /^(#{1,4})\s+(.*)$/.exec(line);
		const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
		const item = bullet || /^\s*\d+[.)]\s+(.*)$/.exec(line);
		if (code) {
			flushPara();
			closeList();
			out.push(codeBlocks[Number(code[1])]);
		} else if (heading) {
			flushPara();
			closeList();
			out.push(`<h4>${inline(heading[2])}</h4>`);
		} else if (item) {
			flushPara();
			const kind = bullet ? "ul" : "ol";
			if (list !== kind) {
				closeList();
				out.push(`<${kind}>`);
				list = kind;
			}
			out.push(`<li>${inline(item[1])}</li>`);
		} else if (!line.trim()) {
			flushPara();
			closeList();
		} else {
			closeList();
			para.push(line);
		}
	}
	flushPara();
	closeList();
	// biome-ignore lint/suspicious/noControlCharactersInRegex: NUL sentinels mark code-block placeholders inserted above
	return out.join("").replace(/\u0000(\d+)\u0000/g, (_, i: string) => codeBlocks[Number(i)]);
}

// ---------- Scrolling ----------
const distanceFromBottom = () => el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight;

/** Keeps the newest content in view unless the user scrolled up; then offers "Jump to latest". */
function follow() {
	if (stick && performance.now() >= holdFollowUntil) el.log.scrollTop = el.log.scrollHeight;
	el.jump.hidden = stick || distanceFromBottom() < 8;
}

function jumpToLatest() {
	stick = true;
	follow();
}

// ---------- Lightbox ----------
function openLightbox(shots: Shot[], start: number, opener: HTMLElement) {
	let index = start;
	const img = S.h("img", { class: "agent-lightbox-img", alt: "" });
	const caption = S.h("div", { class: "agent-lightbox-caption" });
	const show = () => {
		const shot = shots[index];
		img.src = shot.src;
		img.alt = shot.caption || "Image";
		caption.textContent = [shot.caption, shots.length > 1 ? `${index + 1} of ${shots.length}` : ""].filter(Boolean).join(" · ");
	};
	const close = () => {
		overlay.remove();
		opener.focus();
	};
	const overlay = S.h(
		"div",
		{
			class: "agent-lightbox",
			role: "dialog",
			"aria-modal": "true",
			"aria-label": "Image preview",
			tabindex: "-1",
			onclick: close,
			onkeydown: (e: KeyboardEvent) => {
				if (e.key === "Escape") close();
				else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
					index = (index + (e.key === "ArrowRight" ? 1 : shots.length - 1)) % shots.length;
					show();
				} else return;
				e.preventDefault();
				e.stopPropagation();
			},
		},
		S.h("button", { type: "button", class: "agent-lightbox-close", title: "Close (Esc)", "aria-label": "Close" }, S.icon("close", 16)),
		img,
		caption,
	);
	show();
	document.body.append(overlay);
	overlay.focus();
}

function thumbnail(shots: Shot[], index: number, className: string) {
	const shot = shots[index];
	return S.h(
		"button",
		{
			type: "button",
			class: className,
			title: shot.caption ? `${shot.caption} (click to enlarge)` : "Click to enlarge",
			onclick: (e: MouseEvent) => {
				if (e.currentTarget instanceof HTMLElement) openLightbox(shots, index, e.currentTarget);
			},
		},
		S.h("img", { src: shot.src, alt: shot.caption || "Image", loading: "lazy" }),
	);
}

// ---------- Transcript rendering ----------
const imageSrc = (img: ToolImage) => `data:${img.mimeType};base64,${img.data}`;

function startTurn() {
	endStream();
	group = null;
	turn = S.h("div", { class: "turn" });
	turnSteps = 0;
	el.feed.append(turn);
	el.empty.hidden = true;
	return turn;
}

/** The turn receiving output; output before any user message (e.g. a notice) gets a turn of its own. */
const currentTurn = () => turn ?? startTurn();

/** User messages longer than this (characters or lines) show clamped, with "Show all". */
const CLAMP_CHARS = 420;
const CLAMP_LINES = 6;

function addUser(text: string | undefined, images: (ToolImage & { url?: string })[] = []) {
	const shots = images.map((i) => ({ src: i.url || imageSrc(i), caption: "Attached image" }));
	const long = !!text && (text.length > CLAMP_CHARS || text.split("\n").length > CLAMP_LINES);
	const body = text ? S.h("div", { class: "msg-text md", html: markdown(text) }) : null;
	const more = long
		? S.h(
				"button",
				{
					type: "button",
					class: "msg-more",
					"aria-expanded": "false",
					onclick: (e: MouseEvent) => {
						if (!(e.currentTarget instanceof HTMLElement)) return;
						const msg = e.currentTarget.closest(".msg");
						const open = !msg?.classList.contains("expanded");
						msg?.classList.toggle("expanded", open);
						e.currentTarget.textContent = open ? "Show less" : "Show all";
						e.currentTarget.setAttribute("aria-expanded", String(open));
						// The message grows or shrinks under the user's pointer: don't scroll it away.
						holdFollowUntil = performance.now() + 300;
					},
				},
				"Show all",
			)
		: null;
	startTurn().append(
		S.h(
			"div",
			{ class: long ? "msg user clamped" : "msg user" },
			shots.length
				? S.h(
						"div",
						{ class: "msg-images" },
						shots.map((_, i) => thumbnail(shots, i, "msg-thumb")),
					)
				: null,
			body,
			more,
		),
	);
}

/** A new, empty activity group at the end of `parent`. */
function createGroup(parent: HTMLElement): Group {
	const summary = S.h("span", { class: "activity-summary" });
	const failed = S.h("span", { class: "activity-failed", hidden: true });
	const time = S.h("span", { class: "activity-time" });
	const head = S.h(
		"button",
		{ type: "button", class: "activity-head", "aria-expanded": "false" },
		S.h("span", { class: "activity-chevron" }, S.icon("chevronRight", 12)),
		summary,
		failed,
		time,
	);
	const sub = S.h("div", { class: "activity-sub", hidden: true });
	const body = S.h("div", { class: "activity-body" });
	const shotsEl = S.h("div", { class: "activity-shots" });
	const g: Group = {
		el: S.h("div", { class: "activity" }, head, sub, body, shotsEl),
		head,
		summary,
		failed,
		time,
		sub,
		body,
		shotsEl,
		steps: [],
		thoughts: [],
		shots: [],
		open: false,
		anim: null,
	};
	head.addEventListener("click", (e) => {
		// "1 failed" opens the group at the failure.
		const failure = e.target instanceof Element && e.target.closest(".activity-failed") ? openFailures(g.steps)[0] : undefined;
		if (failure) {
			if (!g.open) setGroupOpen(g, true);
			stick = false;
			failure.row.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
			return;
		}
		setGroupOpen(g, !g.open);
	});
	parent.append(g.el);
	return g;
}

/** The activity group receiving the agent's work, opened on demand. */
function currentGroup(): Group {
	group ??= createGroup(currentTurn());
	return group;
}

/** Expands or collapses a group's rows, animating the height (a fade under reduced motion). */
function setGroupOpen(g: Group, open: boolean) {
	g.open = open;
	g.head.setAttribute("aria-expanded", String(open));
	// A group of thinking only has nothing else to show: open its thoughts with it.
	if (open && !g.steps.length) for (const t of g.thoughts) setThoughtOpen(t, true);
	const from = g.body.getBoundingClientRect().height;
	g.anim?.cancel();
	g.anim = null;
	g.el.classList.toggle("open", open);
	if (reducedMotion()) {
		if (open) g.body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE });
		return;
	}
	const to = g.body.getBoundingClientRect().height;
	g.el.classList.add("open"); // rows stay visible while the group shrinks
	const anim = g.body.animate(
		[
			{ height: `${from}px`, overflow: "hidden" },
			{ height: `${to}px`, overflow: "hidden" },
		],
		{ duration: 160, easing: EASE },
	);
	g.anim = anim;
	anim.onfinish = () => {
		if (g.anim !== anim) return;
		g.anim = null;
		g.el.classList.toggle("open", g.open);
	};
}

/** Header text, failures, total time and visibility of a group (after any change to its steps or thoughts). */
function updateGroup(g: Group) {
	const live = g.thoughts.some((t) => t.live);
	// Thinking alone, still streaming: the live line says it all.
	g.head.hidden = !g.steps.length && live;
	if (g.steps.length) g.summary.textContent = activitySummary(g.steps);
	else {
		const known = g.thoughts.every((t) => t.startedAt !== null && t.endedAt !== null);
		const ms = g.thoughts.reduce((sum, t) => sum + ((t.endedAt ?? 0) - (t.startedAt ?? 0)), 0);
		const text = g.thoughts.map((t) => t.text).join("\n");
		g.summary.textContent = thinkingLabel(false, known ? ms : undefined, text);
	}
	// Failures still standing read in the error color, collapsed or not.
	const failed = openFailures(g.steps).length;
	g.failed.hidden = !failed;
	g.failed.textContent = failed ? `${failed} failed` : "";
	// A long thought collapsed to "Thought for 4 m 33 s" keeps its conclusion in view.
	const lastThought = g.thoughts.at(-1);
	const sub = !g.steps.length && lastThought && !lastThought.live ? latestSentence(lastThought.text) : "";
	g.sub.hidden = !sub;
	g.sub.textContent = sub;
	renderGroupTime(g);
}

/**
 * The group's time: while it is the run's active group, the run clock and the turn's step count ("4:12 · 19 steps");
 * once settled, its wall time when worth reading (instant groups show none).
 */
function renderGroupTime(g: Group) {
	let text = "";
	if (g === group && busy && run) {
		text = formatClock(Date.now() - run.startedAt);
		if (turnSteps) text += ` · ${turnSteps} ${turnSteps === 1 ? "step" : "steps"}`;
		clockGroup = g;
	} else {
		const running = g.steps.some((s) => s.status === "running");
		const starts = g.steps.map((s) => s.startedAt).filter((t) => t !== null);
		const ends = g.steps.map((s) => s.endedAt).filter((t) => t !== null);
		const wall = !running && starts.length && ends.length === g.steps.length ? Math.max(...ends) - Math.min(...starts) : 0;
		if (wall >= 1000) text = formatDuration(wall);
	}
	if (g.time.textContent !== text) g.time.textContent = text;
}

function setThoughtOpen(t: Thought, open: boolean) {
	t.head.setAttribute("aria-expanded", String(open));
	t.body.hidden = !open;
	if (open) t.body.textContent = t.text;
}

function renderThought(t: Thought) {
	const ms = t.startedAt !== null && t.endedAt !== null ? t.endedAt - t.startedAt : undefined;
	t.label.textContent = thinkingLabel(t.live, ms, t.text);
	t.preview.textContent = t.live ? "" : latestSentence(t.text, 160);
	if (!t.body.hidden) t.body.textContent = t.text;
}

/** Streamed thinking; `startedAt` null for a finished thought from the transcript (no timing, not live). */
function addThinking(delta: string, startedAt: number | null = Date.now()) {
	if (stream?.kind !== "thinking") {
		endStream();
		const g = currentGroup();
		const label = S.h("span", { class: "thought-label" });
		const preview = S.h("span", { class: "thought-preview" });
		const head = S.h(
			"button",
			{ type: "button", class: "thought-head", "aria-expanded": "false" },
			S.h("span", { class: "step-chevron" }, S.icon("chevronRight", 11)),
			label,
			preview,
		);
		const body = S.h("div", { class: "thought-text", hidden: true });
		const row = S.h("div", { class: "step thought" }, head, body);
		const live = startedAt !== null;
		const thought: Thought = { text: "", startedAt, endedAt: null, live, row, label, preview, head, body, raf: 0 };
		head.addEventListener("click", () => setThoughtOpen(thought, body.hidden));
		g.body.append(row);
		g.thoughts.push(thought);
		stream = { kind: "thinking", thought };
		renderThought(thought);
		updateGroup(g);
	}
	const { thought } = stream;
	thought.text += delta;
	if (!thought.raf) {
		thought.raf = requestAnimationFrame(() => {
			thought.raf = 0;
			renderThought(thought);
			renderLive();
		});
	}
}

function addText(delta: string) {
	if (stream?.kind !== "text") {
		endStream();
		group = null; // text ends the activity group
		const body = S.h("div", { class: "msg-text" });
		currentTurn().append(S.h("div", { class: "msg assistant" }, body));
		stream = { kind: "text", block: { body, text: "", raf: 0 } };
		renderLive();
	}
	const { block } = stream;
	block.text += delta;
	if (!block.raf) {
		block.raf = requestAnimationFrame(() => {
			block.raf = 0;
			block.body.innerHTML = markdown(block.text);
		});
	}
}

/** The streaming block ended (another kind of output started, or the message or run ended). */
function endStream() {
	if (!stream) return;
	if (stream.kind === "thinking") {
		const { thought } = stream;
		cancelAnimationFrame(thought.raf);
		thought.raf = 0;
		if (thought.live) thought.endedAt = Date.now();
		thought.live = false;
		renderThought(thought);
		stream = null;
		const owner = group;
		// Thinking without visible text (some models only report that they thought) leaves no row behind.
		if (owner && !thought.text.trim()) {
			thought.row.remove();
			owner.thoughts = owner.thoughts.filter((t) => t !== thought);
			if (!owner.thoughts.length && !owner.steps.length) {
				owner.el.remove();
				group = null;
			}
		} else if (owner) updateGroup(owner);
	} else {
		const { block } = stream;
		cancelAnimationFrame(block.raf);
		block.raf = 0;
		block.body.innerHTML = markdown(block.text);
		stream = null;
	}
	renderLive();
}

interface ToolInit {
	id?: string;
	name?: string;
	args?: unknown;
	intent?: string;
	status?: StepStatus;
	text?: string;
	images?: ToolImage[];
	/** From the transcript: when the call started and ended (server time). */
	startedAt?: number;
	endedAt?: number;
}

/** A new step row in group `g` (running until settleStep); `startedAt` null when its timing is unknown. */
function createStep(g: Group, { name, args, intent }: ToolInit, startedAt: number | null): Step {
	const argText = stepArg(name, args);
	const verb = S.h("span", { class: "step-verb" });
	const time = S.h("span", { class: "step-time" });
	const detail = S.h(
		"div",
		{ class: "step-detail", hidden: true },
		S.h("div", { class: "step-sub" }, "Input"),
		S.h("pre", {}, JSON.stringify(args ?? {}, null, 2)),
	);
	const arg = argText
		? S.h("span", { class: "step-arg" }, argText)
		: intent
			? S.h("span", { class: "step-arg is-intent" }, intent)
			: S.h("span", { class: "step-arg" });
	const head = S.h(
		"button",
		{ type: "button", class: "step-head", "aria-expanded": "false", title: intent || null },
		S.h("span", { class: "step-mark", "aria-hidden": "true" }),
		verb,
		arg,
		time,
	);
	head.addEventListener("click", () => {
		detail.hidden = !detail.hidden;
		head.setAttribute("aria-expanded", String(!detail.hidden));
	});
	const row = S.h("div", { class: "step running" }, head, detail);
	const step: Step = {
		name,
		args,
		status: "running",
		startedAt,
		endedAt: null,
		row,
		verb,
		arg,
		time,
		detail,
		group: g,
		draft: false,
		lines: 0,
	};
	verb.textContent = stepVerb(step);
	g.body.append(row);
	g.steps.push(step);
	updateGroup(g);
	return step;
}

/** A tool call of the built-in agent; `live` when it starts now, else restored from the transcript. */
function addTool(init: ToolInit, live = true) {
	const drafted = steps.get(init.id);
	if (drafted?.draft) {
		// The call the model was writing is complete: the same row runs it.
		drafted.draft = false;
		drafted.args = init.args;
		drafted.arg.textContent = stepArg(init.name, init.args) || init.intent || "";
		const input = drafted.detail.querySelector("pre");
		if (input) input.textContent = JSON.stringify(init.args ?? {}, null, 2);
		updateGroup(drafted.group);
		renderLive();
		return;
	}
	endStream();
	const step = createStep(currentGroup(), init, live ? Date.now() : (init.startedAt ?? null));
	turnSteps++;
	run?.steps.push(step);
	steps.set(init.id, step);
	const { id, status = "running", text, images } = init;
	if (status !== "running") finishTool({ id, isError: status === "error", text, images }, init.endedAt);
	else renderLive();
}

/** A tool call the model is still writing (tool_draft): a running row from its first token, growing with it. */
function addDraft({ id, name, args, lines }: { id: string; name: string; args: unknown; lines: number }, startedAt = Date.now()) {
	let step = steps.get(id);
	if (!step) {
		endStream();
		step = createStep(currentGroup(), { name, args }, startedAt);
		step.draft = true;
		turnSteps++;
		run?.steps.push(step);
		steps.set(id, step);
	}
	if (!step.draft) return;
	step.args = args;
	step.lines = lines;
	step.arg.textContent = stepArg(name, args);
	updateGroup(step.group);
	renderLive();
}

function finishTool(
	{ id, isError, text, images }: { id?: string; isError: boolean; text?: string; images?: ToolImage[] },
	endedAt?: number,
) {
	const step = steps.get(id);
	if (step?.status !== "running") return;
	settleStep(step, isError, text, images, endedAt);
	quietSince = Date.now();
	renderLive();
}

/** Ends a running step: its status, time, result, error line and screenshots. */
function settleStep(step: Step, isError: boolean, text?: string, images?: ToolImage[], endedAt = Date.now()) {
	step.status = isError ? "error" : "done";
	step.draft = false;
	if (step.startedAt !== null) {
		step.endedAt = endedAt;
		step.time.textContent = formatDuration(step.endedAt - step.startedAt);
	}
	step.row.classList.remove("running");
	step.row.classList.add(step.status);
	step.verb.textContent = stepVerb(step);
	if (text) step.detail.append(S.h("div", { class: "step-sub" }, isError ? "Error" : "Result"), S.h("pre", {}, text));
	if (isError) {
		const message = text?.trim().split("\n")[0].slice(0, 240) || "Failed";
		step.row.insertBefore(S.h("div", { class: "step-error" }, message), step.detail);
	}
	const g = step.group;
	// Collapsed groups show failures still standing: a later attempt at the same call settles earlier ones.
	const arg = stepArg(step.name, step.args);
	for (const other of g.steps) {
		if (other !== step && other.status === "error" && other.name === step.name && stepArg(other.name, other.args) === arg) {
			other.row.classList.add("settled");
		}
	}
	if (images?.length) {
		const caption = [stepVerb(step), arg].filter(Boolean).join(" ");
		for (const img of images) {
			g.shots.push({ src: imageSrc(img), caption });
			g.shotsEl.append(thumbnail(g.shots, g.shots.length - 1, "shot"));
		}
	}
	updateGroup(g);
}

/** What an agent is doing right now, for a live line. */
interface LiveState {
	kind: "tool" | "thinking" | "quiet";
	/** The headline: the current action ("Writing", "Thinking…"). */
	label: string;
	/** What it acts on: "components/Hero.tsx · 214 lines". */
	arg: string;
	since: number | null;
	/** The thought behind it, previewed under the headline. */
	thought?: string;
}

/** A live block's elements: "Writing components/Hero.tsx · 214 lines · 12 s", then the latest thought. */
interface LiveLine {
	el: HTMLDivElement;
	label: HTMLSpanElement;
	arg: HTMLSpanElement;
	time: HTMLSpanElement;
	thought: HTMLButtonElement;
}

function createLiveLine(): LiveLine {
	const label = S.h("span", { class: "live-label" });
	const arg = S.h("span", { class: "live-arg" });
	const time = S.h("span", { class: "live-time" });
	const thought = S.h("button", {
		type: "button",
		class: "live-thought",
		hidden: true,
		"aria-expanded": "false",
		title: "Show the whole thought",
		onclick: () => {
			liveThoughtOpen = !liveThoughtOpen;
			holdFollowUntil = performance.now() + 300;
			renderLive();
		},
	});
	return {
		el: S.h(
			"div",
			{ class: "agent-live", role: "status" },
			S.h("div", { class: "live-head" }, S.h("span", { class: "step-mark" }), label, arg, time),
			thought,
		),
		label,
		arg,
		time,
		thought,
	};
}

/** What the built-in agent is doing right now, for its live block (null when nothing is live). */
function liveState(): LiveState | null {
	if (!busy || stream?.kind === "text") return null;
	const thinking = stream?.kind === "thinking" ? stream.thought : null;
	// The latest thought of this stretch: the one streaming, or the one that led to the running step.
	const thought = thinking?.text ?? group?.thoughts.at(-1)?.text ?? "";
	const running = group?.steps.findLast((s) => s.status === "running");
	if (running) {
		const arg = [stepArg(running.name, running.args), running.lines > 1 ? `${running.lines} lines` : ""].filter(Boolean).join(" · ");
		return { kind: "tool", label: stepVerb(running), arg, since: running.startedAt, thought };
	}
	// Thinking counts from the end of the latest step, so the counter doesn't restart with each thought.
	if (thinking) return { kind: "thinking", label: "Thinking…", arg: "", since: quietSince, thought };
	return { kind: "quiet", label: "Working…", arg: "", since: quietSince, thought };
}

/** Fills a live line and keeps it last in `parent` (asked for only while live); removes it when nothing is live. */
function placeLive(line: LiveLine, state: LiveState | null, parent: () => HTMLElement) {
	if (!state) {
		if (line.el.isConnected) line.el.remove();
		return;
	}
	const host = parent();
	if (line.el.parentElement !== host || line.el !== host.lastElementChild) host.append(line.el);
	if (line.el.dataset.kind !== state.kind) line.el.dataset.kind = state.kind;
	if (line.label.textContent !== state.label) line.label.textContent = state.label;
	if (line.arg.textContent !== state.arg) line.arg.textContent = state.arg;
	const time = state.since === null ? "" : formatElapsed(Date.now() - state.since);
	if (line.time.textContent !== time) line.time.textContent = time;
	const open = liveThoughtOpen && line === el.live;
	const thought = state.thought ? (open ? state.thought.trim() : latestSentence(state.thought)) : "";
	line.thought.hidden = !thought;
	if (line.thought.textContent !== thought) line.thought.textContent = thought;
	line.thought.classList.toggle("open", open);
	line.thought.setAttribute("aria-expanded", String(open));
}

/** Places and fills the live block: in the active group, or at the end of the turn while nothing else shows. */
function renderLive() {
	placeLive(el.live, liveState(), () => group?.el ?? currentTurn());
	// The run clock moved on (text ended the group, or the run ended): the group it left shows its own time.
	if (clockGroup && (clockGroup !== group || !busy)) {
		const left = clockGroup;
		clockGroup = null;
		renderGroupTime(left);
	}
	if (group) renderGroupTime(group);
}

// ---------- Outside agents ----------
/** An outside agent shows as working until this long after its latest call (it reports no end of its turn). */
const OUTSIDE_IDLE_MS = 8000;
/** A call after this long a pause starts a new turn of that agent. */
const OUTSIDE_NEW_TURN_MS = 120_000;

/** An outside agent's (one MCP session's) turn: a header with its name, then one activity group of its calls. */
interface OutsideTurn {
	el: HTMLDivElement;
	state: HTMLSpanElement;
	time: HTMLSpanElement;
	group: Group;
	/** Its calls, by the server's per-session id. */
	steps: Map<string, Step>;
	startedAt: number;
	lastAt: number;
	/** The session left (or the connection dropped): no longer working. */
	left: boolean;
	live: LiveLine;
}

/** The latest turn of each outside session. */
const outsideTurns = new Map<string, OutsideTurn>();
let outsideTicker = 0;

const outsideWorking = (t: OutsideTurn) =>
	!t.left && (t.group.steps.some((s) => s.status === "running") || Date.now() - t.lastAt < OUTSIDE_IDLE_MS);

/** The turn receiving a session's calls: its latest, unless someone else spoke since or it paused for long. */
function outsideTurn(session: string, client: string): OutsideTurn {
	const latest = outsideTurns.get(session);
	if (latest?.el.isConnected && !latest.left && Date.now() - latest.lastAt < OUTSIDE_NEW_TURN_MS) {
		// Other outside agents working alongside don't split it; a prompt or the built-in agent's output does.
		let next = latest.el.nextElementSibling;
		while (next?.classList.contains("outside-turn")) next = next.nextElementSibling;
		if (!next) return latest;
	}
	const state = S.h("span", { class: "outside-state" }, "is working");
	const time = S.h("span", { class: "outside-time" });
	const head = S.h(
		"div",
		{ class: "outside-head" },
		S.h("span", { class: "outside-icon", "aria-hidden": "true" }, S.icon("plug", 13)),
		S.h("span", { class: "outside-name" }, client),
		state,
		time,
	);
	const turnEl = S.h("div", { class: "turn outside-turn", "data-client": client, "data-state": "working" }, head);
	el.feed.append(turnEl);
	el.empty.hidden = true;
	el.noAgent.hidden = true;
	const t: OutsideTurn = {
		el: turnEl,
		state,
		time,
		group: createGroup(turnEl),
		steps: new Map(),
		startedAt: Date.now(),
		lastAt: Date.now(),
		left: false,
		live: createLiveLine(),
	};
	outsideTurns.set(session, t);
	return t;
}

/** Header state, total time and live line of an outside turn. */
function renderOutside(t: OutsideTurn) {
	const working = outsideWorking(t);
	t.el.dataset.state = working ? "working" : "idle";
	t.state.hidden = !working;
	const wall = t.lastAt - t.startedAt;
	t.time.textContent = !working && wall >= 1000 ? formatDuration(wall) : "";
	const running = t.group.steps.findLast((s) => s.status === "running");
	const state: LiveState | null = !working
		? null
		: running
			? { kind: "tool", label: stepVerb(running), arg: stepArg(running.name, running.args), since: running.startedAt }
			: { kind: "quiet", label: "Working…", arg: "", since: t.lastAt };
	placeLive(t.live, state, () => t.group.el);
}

/** Re-renders every outside turn; ticks each second while one is working (live counters, then idle). */
function renderOutsideTurns() {
	let working = false;
	for (const t of outsideTurns.values()) {
		renderOutside(t);
		working ||= outsideWorking(t);
	}
	if (working && !outsideTicker) outsideTicker = window.setInterval(renderOutsideTurns, 1000);
	else if (!working && outsideTicker) {
		window.clearInterval(outsideTicker);
		outsideTicker = 0;
	}
}

/** An outside agent's tool call started or ended. */
function addOutsideActivity(msg: ExternalActivity) {
	const t = outsideTurn(msg.session, msg.client);
	t.lastAt = Date.now();
	let step = t.steps.get(msg.id);
	if (msg.phase === "start" || !step) {
		// An end without its start (the tab opened mid-call) still gets its row.
		step = createStep(t.group, { name: msg.name, args: msg.args }, msg.phase === "start" ? Date.now() : null);
		t.steps.set(msg.id, step);
	}
	if (msg.phase === "end" && step.status === "running") settleStep(step, msg.isError ?? false, msg.text, msg.images);
	renderOutsideTurns();
}

/** A session left (null: every session, the connection dropped): its calls still running won't report their end. */
function endOutside(session: string | null) {
	for (const [key, t] of outsideTurns) {
		if (session !== null && key !== session) continue;
		for (const step of t.steps.values())
			if (step.status === "running") settleStep(step, true, "The outside agent left before this call ended.");
		t.left = true;
	}
	renderOutsideTurns();
}

function addNotice(text: string, kind: "notice" | "error" = "notice") {
	endStream();
	group = null;
	currentTurn().append(S.h("div", { class: `msg ${kind}`, role: kind === "error" ? "alert" : null }, text));
	renderLive();
}

/** A problem with the user's input: a toast on the canvas, a chat notice in agent-only mode (no toast host there). */
function reportError(message: string) {
	if (agentOnly) addNotice(message, "error");
	else S.toast(message, "error");
}

/** Duration, cost, what changed and Revert, in one quiet line under the run's output. */
function addRunFooter(finished: Run, cost: number | undefined) {
	const parts: HTMLElement[] = [S.h("span", {}, formatDuration(Date.now() - finished.startedAt))];
	if (cost) parts.push(S.h("span", {}, formatCost(cost)));
	if (agentOnly) {
		const files = changedFiles(finished.steps);
		if (files.length) {
			const names = files.slice(0, 3).map(baseName).join(", ");
			parts.push(
				S.h(
					"span",
					{ class: "run-files", title: files.join("\n") },
					"Changed ",
					S.h("code", {}, names),
					files.length > 3 ? ` +${files.length - 3}` : "",
				),
			);
		}
	} else {
		const edits = designEdits(finished.steps);
		if (edits) parts.push(S.h("span", {}, `${edits} ${edits === 1 ? "edit" : "edits"}`));
	}
	const footer = S.h("div", { class: "run-footer" });
	parts.forEach((part, i) => {
		if (i) footer.append(S.h("span", { class: "run-sep", "aria-hidden": "true" }, "·"));
		footer.append(part);
	});
	const { snapshot } = finished;
	if (snapshot != null && snapshot !== S.history.current) {
		footer.append(
			S.h(
				"button",
				{
					type: "button",
					class: "run-revert",
					title: "Restore the design as it was before this request (undoable)",
					onclick: (e: MouseEvent) => {
						S.applyArtboardHTML(snapshot);
						S.setSelection([]);
						S.commit();
						if (e.currentTarget instanceof Element) e.currentTarget.replaceWith(S.h("span", { class: "run-revert-done" }, "Reverted"));
						S.toast("Reverted the agent's changes. Ctrl+Z brings them back.");
					},
				},
				"Revert",
			),
		);
	}
	currentTurn().append(footer);
}

/** Drops the chat and every reference into it (new chat, transcript redraw). */
function clearChat() {
	endStream();
	for (const n of [...el.feed.children]) if (n !== el.empty && n !== el.noAgent) n.remove();
	steps.clear();
	turn = null;
	group = null;
	run = null;
	clockGroup = null;
	outsideTurns.clear();
	renderOutsideTurns();
}

/**
 * Rebuilds the chat from the server's transcript (connect, new chat, another tab), grouped like live output. With the
 * run in progress, the panel picks it up where it is: the run clock, the running steps' and the current thought's start
 * times and what streams right now, so every tab shows the same live block.
 */
function renderTranscript(items: TranscriptItem[], inFlight: StateMessage["run"]) {
	clearChat();
	if (inFlight) seedRun(inFlight);
	// The transcript ends with what streams right now: that last item stays open, timed from when it started.
	const live = inFlight?.live;
	const last = items.at(-1);
	const streaming = live && last?.kind === live.kind ? last : undefined;
	for (const item of items) {
		if (item.kind === "user") addUser(item.text, item.images);
		else if (item.kind === "text") addText(item.text ?? "");
		else if (item.kind === "thinking") addThinking(item.text ?? "", item === streaming && live ? live.startedAt : null);
		else if (item.kind === "tool") addTool(item, false);
		else if (item.kind === "error") addNotice(item.text ?? "", "error");
	}
	if (!streaming) endStream();
	// Calls the model is still writing: rows the transcript has (running), or new ones.
	for (const draft of inFlight?.drafts ?? []) {
		const step = steps.get(draft.id);
		if (step?.status === "running") step.draft = true;
		addDraft(draft, draft.startedAt);
	}
	el.empty.hidden = !!items.length || !el.noAgent.hidden;
	jumpToLatest();
	// The panel may still be settling (fonts, its final width): land on the latest once layout is done.
	requestAnimationFrame(() => requestAnimationFrame(follow));
}

/** The run in progress as the server knows it (a tab that opened or reloaded mid-run). */
function seedRun(inFlight: NonNullable<StateMessage["run"]>) {
	run ??= { startedAt: inFlight.startedAt, snapshot: S.history.current, steps: [] };
	run.startedAt = inFlight.startedAt;
	quietSince = inFlight.quietSince;
}

// ---------- Composer ----------
function setBusy(value: boolean) {
	if (busy !== value) {
		busy = value;
		el.panel.toggleAttribute("data-busy", busy);
		window.clearInterval(ticker);
		ticker = busy ? window.setInterval(renderLive, 1000) : 0;
	}
	updateComposer();
	renderLive();
}

/** An agent is connected and can take prompts. */
function ready() {
	const snap = agentStore.getSnapshot();
	return snap.connection === "online" && snap.agent !== null && snap.pending !== "agent";
}

/** Why the composer is disabled, or what to type; shown as its placeholder. */
function placeholder(snap: AgentSnapshot) {
	if (snap.connection === "connecting") return "Connecting to the agent server…";
	if (snap.connection === "offline") return "The agent server isn't running";
	if (snap.connection === "incompatible") return "Update the agent server to continue";
	if (snap.pending === "agent") return "Starting the agent…";
	if (!snap.agent) return "Choose an agent to start";
	if (busy) return "Add to the request while the agent works…";
	return agentOnly ? "Describe a page or a change…" : "Describe a design or a change…";
}

function updateComposer() {
	const hasText = !!el.input.value.trim() || attachments.length > 0;
	const canChat = ready();
	const mode = busy ? (hasText ? "steer" : "stop") : "send";
	if (el.send.dataset.mode !== mode) {
		el.send.dataset.mode = mode;
		el.send.replaceChildren(glyph(mode === "stop" ? "stop" : "send", mode === "stop" ? 14 : 15));
		const label = { send: "Send (Enter)", steer: "Send to the running agent (Enter)", stop: "Stop the agent" }[mode];
		el.send.title = label;
		el.send.setAttribute("aria-label", label);
	}
	el.send.disabled = !canChat || (!busy && !hasText);
	el.steer.hidden = !(canChat && busy && hasText);
	el.input.disabled = !canChat;
	el.attach.disabled = !canChat;
	el.newChat.disabled = !canChat;
	const text = placeholder(agentStore.getSnapshot());
	if (el.input.placeholder !== text) el.input.placeholder = text;
}

function renderContext() {
	const sel = S.getSelection();
	el.context.replaceChildren();
	if (!sel.length) return;
	const label = sel.length === 1 ? S.nameOf(sel[0]) : `${sel.length} layers`;
	el.context.append(
		S.h(
			"button",
			{
				type: "button",
				class: "agent-chip",
				"aria-pressed": String(includeSelection),
				title: includeSelection
					? "The agent will focus on the selected layers (click to leave them out)"
					: "Click to tell the agent about the selection",
				onclick: () => {
					includeSelection = !includeSelection;
					renderContext();
				},
			},
			S.h("span", { class: "agent-chip-label" }, includeSelection ? "Selection" : "Not sent"),
			S.h("span", { class: "agent-chip-value" }, label),
		),
	);
}

function renderAttachments() {
	const shots = attachments.map((a) => ({ src: a.url, caption: "Attachment" }));
	el.attachments.replaceChildren(
		...attachments.map((_, i) =>
			S.h(
				"div",
				{ class: "attachment" },
				thumbnail(shots, i, "attachment-thumb"),
				S.h(
					"button",
					{
						type: "button",
						class: "attachment-remove",
						title: "Remove",
						"aria-label": "Remove attachment",
						onclick: () => {
							attachments.splice(i, 1);
							renderAttachments();
						},
					},
					S.icon("close", 10),
				),
			),
		),
	);
	updateComposer();
}

async function addAttachments(files: Iterable<File>) {
	for (const file of files) {
		if (!file.type.startsWith("image/")) continue;
		try {
			const { src } = await S.prepareImage(await S.readAsDataURL(file), 1568);
			const m = /^data:([^;]+);base64,(.*)$/.exec(src);
			if (m?.[2]) attachments.push({ data: m[2], mimeType: m[1], url: src });
		} catch (err) {
			reportError(errorMessage(err));
		}
	}
	renderAttachments();
}

/** The studio context sent with each prompt (for the model only): the canvas, or the shell's context, plus the brand kit. */
function contextText() {
	const lines = agentOnly ? [promptContext?.() ?? ""] : canvasContext();
	lines.push(brandContext(brandStore.getSnapshot()));
	return lines.filter(Boolean).join("\n");
}

function canvasContext() {
	const { w, h } = S.artboardSize();
	const lines = [`Artboard: "${S.artboard.dataset.name || "Untitled"}" ${w}×${h}px with ${S.allLayers().length} layers.`];
	const sel = S.getSelection();
	if (includeSelection && sel.length) {
		lines.push(`Selected layers: ${sel.map((e) => `${e.id} ("${S.nameOf(e)}", ${S.typeOf(e)})`).join(", ")}.`);
	}
	return lines;
}

function send() {
	const text = el.input.value.trim();
	if (busy && !text && !attachments.length) {
		post({ type: "abort" });
		return;
	}
	if (!ready() || (!text && !attachments.length)) return;
	const images = attachments.map(({ data, mimeType }) => ({ data, mimeType }));
	const context = contextText() || undefined;
	if (!post({ type: "prompt", text: text || "Use the attached image(s) as the brief.", images, context })) return;
	autoSend = false;
	addUser(text, attachments);
	el.input.value = "";
	attachments = [];
	renderAttachments();
	autosize();
	jumpToLatest();
	if (!busy) {
		quietSince = Date.now();
		setBusy(true);
	} else renderLive();
}

function autosize() {
	el.input.style.height = "auto";
	el.input.style.height = `${Math.min(el.input.scrollHeight, INPUT_MAX_HEIGHT)}px`;
	el.input.style.overflowY = el.input.scrollHeight > INPUT_MAX_HEIGHT ? "auto" : "hidden";
}

// ---------- Agent state ----------
const CONNECTION_TITLES: Record<AgentSnapshot["connection"], string> = {
	connecting: "Connecting to the agent server…",
	online: "Connected to the agent server",
	offline: "Agent server not connected",
	incompatible: "The agent server is a different version",
};

/** True when the log shows chat items (not just the built-in placeholders). */
const hasChat = () => [...el.feed.children].some((n) => n !== el.empty && n !== el.noAgent);

/** Renders the connection, empty states, vision warning and composer from the agent snapshot (on every change). */
function renderAgent() {
	const snap = agentStore.getSnapshot();
	if (shown === snap) return;
	shown = snap;
	const online = snap.connection === "online";
	el.conn.dataset.state = snap.connection;
	el.conn.title = online && snap.harness ? `Connected to ${snap.harness}` : CONNECTION_TITLES[snap.connection];
	el.offline.hidden = online;
	if (!online) el.offlineText.textContent = offlineMessage;

	const noAgent = online && !snap.agent;
	el.noAgent.hidden = !noAgent || outsideTurns.size > 0;
	el.empty.hidden = noAgent || hasChat();
	const model = snap.model && snap.models.find((m) => m.provider === snap.model?.provider && m.id === snap.model.id);
	el.visionWarning.hidden = !online || !model || model.vision;

	if (!online && busy) setBusy(false);
	updateComposer();
	if (ready() && autoSend) send();
}

// ---------- Connection ----------
function onMessage(msg: ServerMessage) {
	switch (msg.type) {
		case "state":
			if (msg.transcript) renderTranscript(msg.transcript, msg.run);
			else if (msg.run) seedRun(msg.run);
			setBusy(msg.busy);
			break;
		case "tool_call":
			void answerToolCall(msg, studioMode(), S.runAgentTool).then(post);
			break;
		case "run_start":
			run = { startedAt: Date.now(), snapshot: S.history.current, steps: [] };
			quietSince = Date.now();
			setBusy(true);
			break;
		case "user_message":
			// Sent from another tab of this project.
			addUser(msg.text, msg.images);
			jumpToLatest();
			break;
		case "tool_draft":
			addDraft(msg);
			break;
		case "text_delta":
			addText(msg.delta);
			break;
		case "thinking_delta":
			addThinking(msg.delta);
			break;
		case "assistant_end":
			endStream();
			break;
		case "tool_start":
			addTool(msg);
			break;
		case "tool_end":
			finishTool(msg);
			break;
		case "run_end": {
			endStream();
			const finished = run;
			run = null;
			setBusy(false);
			if (finished) addRunFooter(finished, msg.cost);
			break;
		}
		case "notice":
			addNotice(msg.text);
			break;
		case "error":
			addNotice(msg.message, "error");
			break;
		case "external_activity":
			addOutsideActivity(msg);
			break;
		case "external_session":
			if (msg.state === "disconnected") endOutside(msg.session);
			break;
	}
}

/** The browser transport for agent-socket.ts. */
const openWebSocket: OpenSocket = (url, handlers) => {
	const ws = new WebSocket(url);
	ws.onopen = handlers.open;
	ws.onmessage = (e: MessageEvent<unknown>) => handlers.message(e.data);
	ws.onclose = handlers.close;
	return { send: (data) => ws.send(data), close: () => ws.close(), isOpen: () => ws.readyState === WebSocket.OPEN };
};

function connect(projectRef: ProjectRef | undefined) {
	liveEvents.setProject(projectRef ?? null);
	socket = createAgentSocket({
		url: agentUrl,
		open: openWebSocket,
		projectRef,
		onOpen() {
			everConnected = true;
		},
		onMessage(msg) {
			agentStore.dispatch(msg);
			onMessage(msg);
			liveEvents.handleMessage(msg);
		},
		onIncompatible(otherVersion) {
			offlineMessage =
				`The studio and the agent server at ${agentUrl} are different versions ` +
				`(protocol ${PROTOCOL_VERSION} vs ${otherVersion || "unknown"}).\n\n` +
				"Update both from the same checkout and restart with:\n  bun run dev";
			setBusy(false);
			agentStore.dispatch({ type: "connection", connection: "incompatible" });
		},
		onClose() {
			setBusy(false);
			liveEvents.handleDisconnect();
			endOutside(null);
			const wasOnline = agentStore.getSnapshot().connection === "online";
			offlineMessage = everConnected
				? "Lost the connection to the agent server. Reconnecting…"
				: `The agent server isn't running (${agentUrl}).\n\nStart everything from the repository root with:\n  bun run dev`;
			agentStore.dispatch({ type: "connection", connection: wasOnline ? "connecting" : "offline" });
			shown = null; // the message may change while the snapshot stays the same
			renderAgent();
		},
	});
	socket.connect();
}

// ---------- Panel ----------
S.toggleAgentPanel = (open = !host.classList.contains("agent-open")) => {
	host.classList.toggle("agent-open", open);
	S.settings.agentOpen = open;
	S.saveSettings();
	document.getElementById("agentToggle")?.classList.toggle("active", open);
	if (open) requestAnimationFrame(() => el.input.focus());
};

function emptyState() {
	const suggestions = !agentOnly ? DESIGN_SUGGESTIONS : projectType === "app" ? APP_SUGGESTIONS : WEBSITE_SUGGESTIONS;
	return S.h(
		"div",
		{ class: "agent-empty" },
		S.h("div", { class: "agent-empty-title" }, agentOnly ? "What should we build?" : "What should we design?"),
		S.h(
			"p",
			{ class: "agent-empty-text" },
			agentOnly
				? "The agent edits the code and checks the site at several widths."
				: "The agent builds on the canvas and checks its work. Every change can be undone.",
		),
		S.h(
			"div",
			{ class: "agent-suggestions" },
			suggestions.map((s) =>
				S.h(
					"button",
					{
						type: "button",
						class: "suggestion",
						onclick: () => {
							el.input.value = s;
							autosize();
							updateComposer();
							el.input.focus();
						},
					},
					s,
				),
			),
		),
	);
}

S.initAgentPanel = (options = {}) => {
	agentOnly = studioMode() === "agent-only";
	promptContext = options.promptContext;
	projectType = options.projectRef?.type ?? null;
	const live = createLiveLine();
	const noAgent = S.h(
		"div",
		{ class: "agent-empty", hidden: true },
		S.h("div", { class: "agent-empty-title" }, "Choose an agent to start"),
		S.h(
			"p",
			{ class: "agent-empty-text" },
			"Vermilion works with the agent you pick: omp, or Claude Agent with your own Anthropic API key. You can switch any time.",
		),
		S.h("button", { type: "button", class: "btn", onclick: () => openAgentSettings.emit() }, "Choose an agent"),
	);
	el = {
		panel: S.$("#agentPanel"),
		log: S.$("#agentLog"),
		feed: S.h("div", { class: "agent-feed" }),
		jump: S.$<HTMLButtonElement>("#agentJump"),
		input: S.$<HTMLTextAreaElement>("#agentInput"),
		send: S.$<HTMLButtonElement>("#agentSend"),
		steer: S.$("#agentSteer"),
		attach: S.$<HTMLButtonElement>("#agentAttach"),
		newChat: S.$<HTMLButtonElement>("#agentNew"),
		conn: S.$("#agentConn"),
		context: S.$("#agentContext"),
		attachments: S.$("#agentAttachments"),
		offline: S.$("#agentOffline"),
		offlineText: S.$("#agentOfflineText"),
		visionWarning: S.$("#agentVision"),
		live,
		empty: emptyState(),
		noAgent,
	};
	el.feed.append(el.noAgent, el.empty);
	el.log.append(el.feed);

	S.$("#agentSettings").replaceChildren(S.icon("sliders", 15));
	el.newChat.replaceChildren(S.icon("plus", 15));
	S.$("#agentClose").replaceChildren(S.icon("close", 15));
	el.attach.replaceChildren(S.icon("image", 15));
	el.jump.append(S.icon("chevronDown", 12));
	S.$("#agentClose").title = S.tip("Hide the agent", "toggle-agent");
	host = S.$(":has(> #agentPanel)");
	if (!agentOnly) S.$("#agentToggle").prepend(S.icon("agent", 16));

	// Following stops only when the user scrolls up (wheel, touch, keys, the scrollbar), never because layout moved
	// the bottom away (text re-wrapping as the panel takes its width, images loading); reaching the bottom resumes it.
	el.log.addEventListener(
		"scroll",
		() => {
			if (distanceFromBottom() < 24) stick = true;
			el.jump.hidden = stick || distanceFromBottom() < 8;
		},
		{ passive: true },
	);
	const unstick = () => {
		stick = false;
	};
	el.log.addEventListener(
		"wheel",
		(e) => {
			if (e.deltaY < 0) unstick();
		},
		{ passive: true },
	);
	el.log.addEventListener("touchmove", unstick, { passive: true });
	el.log.addEventListener("keydown", (e) => {
		if (["ArrowUp", "PageUp", "Home"].includes(e.key) || (e.key === " " && e.shiftKey)) unstick();
	});
	el.log.addEventListener("pointerdown", (e) => {
		// On the log's own scrollbar (right of its content box).
		if (e.target === el.log && e.offsetX >= el.log.clientWidth) unstick();
	});
	const followResize = new ResizeObserver(follow);
	followResize.observe(el.feed);
	followResize.observe(el.log);
	// Expanding or collapsing keeps the clicked row in place; afterwards the log follows only if still at the bottom.
	el.feed.addEventListener("click", (e) => {
		if (!(e.target instanceof Element && e.target.closest(".activity-head, .thought-head, .step-head"))) return;
		holdFollowUntil = performance.now() + 300;
		window.setTimeout(() => {
			stick = distanceFromBottom() < 24;
			follow();
		}, 320);
	});
	el.jump.addEventListener("click", jumpToLatest);

	el.send.addEventListener("click", send);
	el.input.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			send();
		}
	});
	el.input.addEventListener("input", () => {
		autosize();
		updateComposer();
	});
	el.input.addEventListener("paste", (e) => {
		const files = [...(e.clipboardData?.items ?? [])]
			.filter((i) => i.kind === "file")
			.map((i) => i.getAsFile())
			.filter((f): f is File => f !== null);
		if (files.length) {
			e.preventDefault();
			void addAttachments(files);
		}
	});
	const composer = S.$("#agentComposer");
	composer.addEventListener("dragover", (e) => {
		if ([...(e.dataTransfer?.types ?? [])].includes("Files")) {
			e.preventDefault();
			composer.classList.add("drop");
		}
	});
	composer.addEventListener("dragleave", (e) => {
		if (!(e.relatedTarget instanceof Node && composer.contains(e.relatedTarget))) composer.classList.remove("drop");
	});
	composer.addEventListener("drop", (e) => {
		e.preventDefault();
		composer.classList.remove("drop");
		void addAttachments([...(e.dataTransfer?.files ?? [])]);
	});
	el.attach.addEventListener("click", async () => addAttachments(await S.pickFiles("image/*", true)));
	el.newChat.addEventListener("click", () => {
		if (!ready()) return;
		post({ type: "new_chat" });
		attachments = [];
		renderAttachments();
	});
	S.$("#agentSettings").addEventListener("click", () => openAgentSettings.emit());
	S.$("#agentClose").addEventListener("click", () => S.toggleAgentPanel(false));
	document.getElementById("agentToggle")?.addEventListener("click", () => S.toggleAgentPanel());

	if (!agentOnly) {
		S.on("selection", renderContext);
		renderContext();
	}
	autosize();
	S.toggleAgentPanel(S.settings.agentOpen);

	const search = window.location.search;
	const override =
		agentUrlOverride(search) ?? (options.agentUrl ? agentUrlOverride(`?agentUrl=${encodeURIComponent(options.agentUrl)}`) : null);
	if (override) agentUrl = override;
	else if (new URLSearchParams(search).has("agentUrl") || options.agentUrl) {
		console.warn(`Ignored the agent URL override: only ws://localhost or ws://127.0.0.1 URLs are accepted. Using ${agentUrl}.`);
	}
	agentStore.subscribe(renderAgent);
	renderAgent();
	connect(options.projectRef);
};

S.sendToAgent = post;

S.promptAgent = (text, images = []) => {
	const parsed = ImageData.array().max(20).safeParse(images);
	if (!parsed.success) throw new Error("Prompt images must be base64 image data (at most 20).");
	S.toggleAgentPanel(true);
	el.input.value = text;
	attachments = parsed.data.map((img) => ({ ...img, url: imageSrc(img) }));
	renderAttachments();
	autosize();
	autoSend = true;
	if (ready()) send();
};
