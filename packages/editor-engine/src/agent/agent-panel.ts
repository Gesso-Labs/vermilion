/* Design Studio: the agent panel. A chat UI connected over WebSocket to the agent server
   (apps/agent-server), which runs an omp agent session; the agent's design_* tool calls come back here
   and run against the live document. Every message is validated with @design-studio/protocol. */
import { type ClientMessage, type ModelInfo, PROTOCOL_VERSION, ServerMessage, type TranscriptItem } from "@design-studio/protocol";
import { S } from "../engine/core";
import { isRecord, optString, type ToolImage } from "./agent-tools";

declare module "../engine/core" {
	interface Studio {
		/** Shows or hides the agent panel (default: toggles it) and remembers the choice. */
		toggleAgentPanel(open?: boolean): void;
		initAgentPanel(): void;
	}
}

type ToolCallMessage = Extract<ServerMessage, { type: "tool_call" }>;

type ToolStatus = NonNullable<TranscriptItem["status"]>;

/** Sends a validated-by-type message to the agent server (no-op while disconnected). */
const post = (msg: ClientMessage) => ws?.send(JSON.stringify(msg));

// ---------- Panel state ----------
interface AgentState {
	harness?: string;
	models: ModelInfo[];
	model?: { provider: string; id: string } | null;
	thinking?: string;
	thinkingLevels: string[];
}

/** An image attached to the next prompt; `url` is the data URL used for the preview. */
interface Attachment extends ToolImage {
	url: string;
}

/** The block currently receiving streamed text. */
interface StreamBlock {
	kind: "text" | "thinking";
	node: HTMLElement;
	body: HTMLDivElement;
	text: string;
	raf: number;
}

interface ToolCard {
	card: HTMLDivElement;
	detail: HTMLDivElement;
	intent: HTMLSpanElement;
	images: HTMLDivElement;
	name: string | undefined;
}

interface PanelElements {
	log: HTMLElement;
	input: HTMLTextAreaElement;
	send: HTMLButtonElement;
	model: HTMLSelectElement;
	thinking: HTMLSelectElement;
	conn: HTMLElement;
	context: HTMLElement;
	attachments: HTMLElement;
	offline: HTMLElement;
	offlineText: HTMLElement;
	visionWarning: HTMLElement;
	working: HTMLDivElement;
	empty: HTMLDivElement;
}

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL || "ws://localhost:4317/ws";
let everConnected = false;
const TOOL_LABELS: Record<string, string> = {
	design_read: "Reading the design",
	design_render: "Looking at the design",
	design_write: "Building the design",
	design_insert: "Adding layers",
	design_replace: "Reworking a layer",
	design_update: "Editing layers",
	design_delete: "Deleting layers",
	design_arrange: "Arranging layers",
	design_artboard: "Changing the artboard",
	design_add_image: "Placing an image",
	design_lint: "Checking quality",
	design_undo: "Undoing",
	web_search: "Searching the web",
	todo: "Planning",
	generate_image: "Generating an image",
	find_product_images: "Finding product photos",
};
const SUGGESTIONS = [
	"Design an Instagram post (1080×1080) launching the Nike React Gato: bold, sporty, premium.",
	"Critique this design, then apply your top 3 improvements.",
	"Make the current design feel more premium without changing the copy.",
	'Create a YouTube thumbnail: "I tested 10 indoor football shoes".',
];

let ws: WebSocket | null = null;
let connected = false;
let busy = false;
let state: AgentState = { models: [], thinkingLevels: [] };
let last: StreamBlock | null = null;
let runSnapshot: string | null = null;
let includeSelection = true;
let attachments: Attachment[] = [];
const toolCards = new Map<string | undefined, ToolCard>();
// Assigned by initAgentPanel before anything else in this module runs.
let el: PanelElements;

const errorMessage = (err: unknown) => (err instanceof Error && err.message) || String(err);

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

// ---------- Transcript rendering ----------
const nearBottom = () => el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight < 80;
const scrollDown = (force = false) => {
	if (force || nearBottom()) requestAnimationFrame(() => (el.log.scrollTop = el.log.scrollHeight));
};

function append<T extends Node>(node: T) {
	const stick = nearBottom();
	el.log.insertBefore(node, el.working);
	if (stick) scrollDown(true);
	el.empty.hidden = true;
	return node;
}

const imageSrc = (img: ToolImage) => `data:${img.mimeType};base64,${img.data}`;

function addUser(text: string | undefined, images: (ToolImage & { url?: string })[] = []) {
	last = null;
	append(
		S.h(
			"div",
			{ class: "msg user" },
			images.length
				? S.h(
						"div",
						{ class: "msg-images" },
						images.map((i) => S.h("img", { src: i.url || imageSrc(i), alt: "Attached image" })),
					)
				: null,
			text ? S.h("div", { class: "msg-text" }, text) : null,
		),
	);
}

function addStream(kind: StreamBlock["kind"], delta: string) {
	if (!last || last.kind !== kind) {
		const body = S.h("div", { class: "msg-text" });
		const node =
			kind === "thinking"
				? S.h("details", { class: "msg thinking" }, S.h("summary", {}, "Thinking"), body)
				: S.h("div", { class: "msg assistant" }, body);
		append(node);
		last = { kind, node, body, text: "", raf: 0 };
	}
	const block = last;
	block.text += delta;
	if (!block.raf) {
		block.raf = requestAnimationFrame(() => {
			block.raf = 0;
			const stick = nearBottom();
			if (block.kind === "thinking") block.body.textContent = block.text;
			else block.body.innerHTML = markdown(block.text);
			if (stick) scrollDown(true);
		});
	}
}

function summarizeArgs(name: string | undefined, args: unknown): string {
	const a: Record<string, unknown> = isRecord(args) ? args : {};
	if (name === "design_update" && Array.isArray(a.changes))
		return a.changes.map((c: unknown) => (isRecord(c) ? c.id : undefined)).join(", ");
	if (name === "design_delete" || name === "design_arrange") {
		const ids: unknown[] = Array.isArray(a.ids) ? a.ids : [];
		return [a.action, ...ids].filter(Boolean).join(" ");
	}
	if (name === "design_render") return [a.layer_id && `zoom ${String(a.layer_id)}`, a.annotate && "annotated"].filter(Boolean).join(", ");
	if (name === "web_search") return optString(a.query) || "";
	if (name === "generate_image") return optString(a.subject) || "";
	if (name === "design_add_image") return optString(a.name) || "";
	return "";
}

interface ToolInit {
	id?: string;
	name?: string;
	args?: unknown;
	intent?: string;
	status?: ToolStatus;
	text?: string;
	images?: ToolImage[];
}

function addTool({ id, name, args, intent, status = "running", text, images }: ToolInit) {
	last = null;
	const detail = S.h("div", { class: "tool-detail", hidden: true });
	const intentEl = S.h("span", { class: "tool-intent" }, intent || summarizeArgs(name, args));
	const imagesEl = S.h("div", { class: "tool-images" });
	const card = S.h(
		"div",
		{ class: `tool-card ${status}` },
		S.h(
			"button",
			{ class: "tool-head", onclick: () => (detail.hidden = !detail.hidden) },
			S.h("span", { class: "tool-status" }),
			S.h("span", { class: "tool-label" }, (name && TOOL_LABELS[name]) || name),
			intentEl,
		),
		detail,
		imagesEl,
	);
	detail.append(S.h("div", { class: "tool-sub" }, "Input"), S.h("pre", {}, JSON.stringify(args ?? {}, null, 2)));
	toolCards.set(id, { card, detail, intent: intentEl, images: imagesEl, name });
	append(card);
	if (status !== "running") finishTool({ id, isError: status === "error", text, images });
}

function finishTool({ id, isError, text, images }: { id?: string; isError: boolean; text?: string; images?: ToolImage[] }) {
	const entry = toolCards.get(id);
	if (!entry) return;
	entry.card.classList.remove("running");
	entry.card.classList.add(isError ? "error" : "done");
	if (text) entry.detail.append(S.h("div", { class: "tool-sub" }, isError ? "Error" : "Result"), S.h("pre", {}, text));
	if (isError && text) entry.intent.textContent = text.split("\n")[0].slice(0, 140);
	for (const img of images || []) {
		const src = imageSrc(img);
		entry.images.append(
			S.h("img", {
				src,
				alt: "Tool image",
				title: "Open full size",
				onclick: () => window.open()?.document.write(`<img src="${src}" style="max-width:100%">`),
			}),
		);
	}
	scrollDown();
}

function addNotice(text: string, kind = "notice") {
	last = null;
	append(S.h("div", { class: `msg ${kind}` }, text));
}

function addRunFooter(cost: number | undefined, snapshot: string | null) {
	const changed = snapshot != null && snapshot !== S.history.current;
	if (!changed && !cost) return;
	const footer = S.h("div", { class: "run-footer" });
	if (cost) footer.append(S.h("span", {}, `$${cost.toFixed(cost < 0.1 ? 3 : 2)}`));
	if (changed) {
		footer.append(
			S.h(
				"button",
				{
					class: "link-btn",
					title: "Restore the design as it was before this request (undoable)",
					onclick: (e: MouseEvent) => {
						S.applyArtboardHTML(snapshot);
						S.setSelection([]);
						S.commit();
						if (e.target instanceof Element) e.target.replaceWith(S.h("span", {}, "Reverted"));
						S.toast("Reverted the agent's changes. Ctrl+Z brings them back.");
					},
				},
				"Revert these changes",
			),
		);
	}
	append(footer);
}

function renderTranscript(items: TranscriptItem[] | undefined) {
	for (const n of [...el.log.children]) if (n !== el.working && n !== el.empty) n.remove();
	toolCards.clear();
	last = null;
	for (const item of items || []) {
		if (item.kind === "user") addUser(item.text, item.images);
		else if (item.kind === "text") addStream("text", item.text ?? "");
		else if (item.kind === "thinking") addStream("thinking", item.text ?? "");
		else if (item.kind === "tool") addTool(item);
		else if (item.kind === "error") addNotice(item.text ?? "", "error");
	}
	last = null;
	el.empty.hidden = !!items?.length;
	scrollDown(true);
}

// ---------- Header & composer ----------
function renderConfig() {
	const groups = new Map<string, ModelInfo[]>();
	for (const m of state.models) {
		let models = groups.get(m.provider);
		if (!models) {
			models = [];
			groups.set(m.provider, models);
		}
		models.push(m);
	}
	el.model.replaceChildren(
		...[...groups].map(([provider, models]) =>
			S.h(
				"optgroup",
				{ label: provider },
				models.map((m) => S.h("option", { value: `${m.provider}/${m.id}` }, `${m.name}${m.vision ? "" : " (can't see images)"}`)),
			),
		),
	);
	if (state.model) el.model.value = `${state.model.provider}/${state.model.id}`;
	el.thinking.replaceChildren(...state.thinkingLevels.map((l) => S.h("option", { value: l }, `Thinking: ${l}`)));
	el.thinking.value = state.thinking || "auto";
	const model = state.model;
	const current = model && state.models.find((m) => m.provider === model.provider && m.id === model.id);
	el.visionWarning.hidden = !current || current.vision;
}

function setBusy(value: boolean) {
	busy = value;
	el.working.hidden = !busy;
	updateSendButton();
	if (busy) scrollDown();
}

function updateSendButton() {
	const hasText = !!el.input.value.trim() || attachments.length > 0;
	el.send.textContent = busy ? (hasText ? "Steer" : "Stop") : "Send";
	el.send.classList.toggle("danger", busy && !hasText);
	el.send.disabled = !connected || (!busy && !hasText);
	el.send.title = busy ? (hasText ? "Send this now to redirect the agent while it works" : "Stop the agent") : "Send (Enter)";
}

function renderContext() {
	const sel = S.getSelection();
	el.context.replaceChildren();
	if (!sel.length) return;
	const label = sel.length === 1 ? `Selection: ${S.nameOf(sel[0])}` : `Selection: ${sel.length} layers`;
	el.context.append(
		S.h(
			"button",
			{
				class: `chip${includeSelection ? " on" : ""}`,
				title: includeSelection
					? "The agent will focus on the selected layers (click to turn off)"
					: "Click to tell the agent about the selection",
				onclick: () => {
					includeSelection = !includeSelection;
					renderContext();
				},
			},
			S.icon(includeSelection ? "link" : "close", 12),
			label,
		),
	);
}

function renderAttachments() {
	el.attachments.replaceChildren(
		...attachments.map((a, i) =>
			S.h(
				"div",
				{ class: "attachment" },
				S.h("img", { src: a.url, alt: "Attachment" }),
				S.h(
					"button",
					{
						title: "Remove",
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
	updateSendButton();
}

async function addAttachments(files: Iterable<File>) {
	for (const file of files) {
		if (!file.type.startsWith("image/")) continue;
		try {
			const { src } = await S.prepareImage(await S.readAsDataURL(file), 1568);
			const m = /^data:([^;]+);base64,(.*)$/.exec(src);
			if (m?.[2]) attachments.push({ data: m[2], mimeType: m[1], url: src });
		} catch (err) {
			S.toast(errorMessage(err), "error");
		}
	}
	renderAttachments();
}

function contextText() {
	const { w, h } = S.artboardSize();
	const lines = [`Artboard: "${S.artboard.dataset.name || "Untitled"}" ${w}×${h}px with ${S.allLayers().length} layers.`];
	const sel = S.getSelection();
	if (includeSelection && sel.length) {
		lines.push(`Selected layers: ${sel.map((e) => `${e.id} ("${S.nameOf(e)}", ${S.typeOf(e)})`).join(", ")}.`);
	}
	return lines.join("\n");
}

function send() {
	const text = el.input.value.trim();
	if (busy && !text && !attachments.length) {
		post({ type: "abort" });
		return;
	}
	if (!connected || !ws || (!text && !attachments.length)) return;
	const images = attachments.map(({ data, mimeType }) => ({ data, mimeType }));
	addUser(text, attachments);
	post({ type: "prompt", text: text || "Use the attached image(s) as the brief.", images, context: contextText() });
	el.input.value = "";
	attachments = [];
	renderAttachments();
	autosize();
	if (!busy) setBusy(true);
}

function autosize() {
	el.input.style.height = "auto";
	el.input.style.height = `${Math.min(el.input.scrollHeight, 200)}px`;
}

// ---------- Connection ----------
function setConnection(ok: boolean, message?: string) {
	connected = ok;
	el.conn.classList.toggle("ok", ok);
	el.conn.title = ok ? `Connected to the agent (${state.harness || "omp"})` : "Agent server not connected";
	el.offline.hidden = ok;
	if (message) el.offlineText.textContent = message;
	updateSendButton();
}

async function onToolCall(msg: ToolCallMessage) {
	try {
		post({ type: "tool_result", id: msg.id, result: await S.runAgentTool(msg.name, msg.args) });
	} catch (err) {
		post({ type: "tool_result", id: msg.id, error: errorMessage(err) });
	}
}

function onMessage(msg: ServerMessage) {
	switch (msg.type) {
		case "state":
			state = {
				harness: msg.harness,
				models: msg.models,
				model: msg.model,
				thinking: msg.thinking,
				thinkingLevels: msg.thinkingLevels,
			};
			renderConfig();
			if (msg.transcript) renderTranscript(msg.transcript);
			setBusy(msg.busy);
			break;
		case "tool_call":
			void onToolCall(msg);
			break;
		case "run_start":
			runSnapshot = S.history.current;
			setBusy(true);
			break;
		case "text_delta":
			addStream("text", msg.delta);
			break;
		case "thinking_delta":
			addStream("thinking", msg.delta);
			break;
		case "assistant_end":
			last = null;
			break;
		case "tool_start":
			addTool(msg);
			break;
		case "tool_end":
			finishTool(msg);
			break;
		case "run_end":
			setBusy(false);
			addRunFooter(msg.cost, runSnapshot);
			runSnapshot = null;
			break;
		case "notice":
			addNotice(msg.text);
			break;
		case "error":
			addNotice(msg.message, "error");
			break;
	}
}

function connect() {
	const socket = new WebSocket(AGENT_URL);
	ws = socket;
	let versionMismatch: string | null = null;
	socket.onopen = () => {
		everConnected = true;
		setConnection(true);
	};
	socket.onmessage = (e: MessageEvent<unknown>) => {
		if (typeof e.data !== "string") return;
		const parsed = ServerMessage.safeParse(JSON.parse(e.data));
		if (!parsed.success) {
			console.warn("Ignored an invalid message from the agent server", parsed.error.issues);
			return;
		}
		const msg = parsed.data;
		if (msg.type === "state" && msg.protocol !== PROTOCOL_VERSION) {
			versionMismatch =
				`The studio and the agent server are different versions (protocol ${PROTOCOL_VERSION} vs ${msg.protocol}).\n\n` +
				"Update both from the same checkout and restart with:\n  bun run dev";
			socket.close();
			return;
		}
		onMessage(msg);
	};
	socket.onclose = () => {
		ws = null;
		setBusy(false);
		if (versionMismatch) {
			setConnection(false, versionMismatch);
			return; // reconnecting can't fix a version mismatch
		}
		setConnection(
			false,
			everConnected
				? "Lost the connection to the agent server. Reconnecting…"
				: `The agent server isn't running (${AGENT_URL}).\n\nStart everything from the repository root with:\n  bun run dev`,
		);
		setTimeout(connect, 2000);
	};
}

// ---------- Panel ----------
S.toggleAgentPanel = (open = !S.$(".studio").classList.contains("agent-open")) => {
	S.$(".studio").classList.toggle("agent-open", open);
	S.settings.agentOpen = open;
	S.saveSettings();
	S.$("#agentToggle").classList.toggle("active", open);
	if (open) requestAnimationFrame(() => el.input.focus());
};

S.initAgentPanel = () => {
	const working = S.h("div", { class: "working", hidden: true }, S.h("span", { class: "dots" }), "Working");
	const empty = S.h(
		"div",
		{ class: "agent-empty" },
		S.h("div", { class: "agent-empty-title" }, S.icon("sparkles", 22), "What should we design?"),
		S.h(
			"p",
			{},
			"Describe a design or a change. The agent builds it on the canvas, looks at the result and refines it. Every change can be undone.",
		),
		SUGGESTIONS.map((s) =>
			S.h(
				"button",
				{
					class: "suggestion",
					onclick: () => {
						el.input.value = s;
						autosize();
						updateSendButton();
						el.input.focus();
					},
				},
				s,
			),
		),
	);
	el = {
		log: S.$("#agentLog"),
		input: S.$<HTMLTextAreaElement>("#agentInput"),
		send: S.$<HTMLButtonElement>("#agentSend"),
		model: S.$<HTMLSelectElement>("#agentModel"),
		thinking: S.$<HTMLSelectElement>("#agentThinking"),
		conn: S.$("#agentConn"),
		context: S.$("#agentContext"),
		attachments: S.$("#agentAttachments"),
		offline: S.$("#agentOffline"),
		offlineText: S.$("#agentOfflineText"),
		visionWarning: S.$("#agentVision"),
		working,
		empty,
	};
	el.log.append(el.empty, el.working);

	S.$("#agentIcon").replaceChildren(S.icon("sparkles", 16));
	S.$("#agentNew").replaceChildren(S.icon("plus", 15));
	S.$("#agentClose").replaceChildren(S.icon("close", 15));
	S.$("#agentAttach").replaceChildren(S.icon("image", 16));
	S.$("#agentToggle").prepend(S.icon("sparkles", 16));

	el.send.addEventListener("click", send);
	el.input.addEventListener("keydown", (e) => {
		if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
			e.preventDefault();
			send();
		}
	});
	el.input.addEventListener("input", () => {
		autosize();
		updateSendButton();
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
	const composer = S.$(".agent-composer");
	composer.addEventListener("dragover", (e) => {
		if ([...(e.dataTransfer?.types ?? [])].includes("Files")) e.preventDefault();
	});
	composer.addEventListener("drop", (e) => {
		e.preventDefault();
		void addAttachments([...(e.dataTransfer?.files ?? [])]);
	});
	S.$("#agentAttach").addEventListener("click", async () => addAttachments(await S.pickFiles("image/*", true)));
	S.$("#agentNew").addEventListener("click", () => {
		if (!connected || !ws) return;
		post({ type: "new_chat" });
		attachments = [];
		renderAttachments();
	});
	S.$("#agentClose").addEventListener("click", () => S.toggleAgentPanel(false));
	S.$("#agentToggle").addEventListener("click", () => S.toggleAgentPanel());
	el.model.addEventListener("change", () => {
		const [provider, ...rest] = el.model.value.split("/");
		post({ type: "set_model", provider, id: rest.join("/") });
	});
	el.thinking.addEventListener("change", () => post({ type: "set_thinking", level: el.thinking.value }));

	S.on("selection", renderContext);
	S.toggleAgentPanel(S.settings.agentOpen);
	renderContext();
	setConnection(false, "Connecting to the agent server…");
	connect();
};
