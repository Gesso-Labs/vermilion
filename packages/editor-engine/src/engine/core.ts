/* Design Studio: core namespace, utilities, colors, events, selection, history, persistence, commands.

   Every editor module imports `S` and attaches its part of the API to it. Each module also declares
   the members it adds by augmenting the `Studio` interface below:

     declare module "../engine/core" {
       interface Studio { myFeature(x: number): void }
     }
     S.myFeature = (x) => { ... };

   src/index.ts imports the modules in dependency order, so every member exists before startup. */

import type { BrandKit } from "../api";

/** A layer is any element child of the artboard or of a group (div, img, svg wrapper…). */
export type Layer = HTMLElement;

export type RenderPart = "layers" | "props" | "code" | "overlay" | "status";

/** Events the editor emits through `S.emit` and listens to with `S.on`, with their arguments. */
export interface StudioEvents {
	render: [parts: Set<RenderPart>];
	selection: [];
	history: [];
	document: [];
	tool: [];
}

export interface Settings {
	snapObjects: boolean;
	snapGrid: boolean;
	showGrid: boolean;
	gridSize: number;
	codeOpen: boolean;
	codeHeight: number;
	liveCode: boolean;
	codeTab: "element" | "artboard";
	constrain: boolean;
	agentOpen: boolean;
	/** The user's brand kit (validated on load, see src/brand.ts). */
	brand: BrandKit | null;
}

export interface ViewState {
	zoom: number;
	panX: number;
	panY: number;
}

export interface History {
	undo: string[];
	redo: string[];
	current: string | null;
}

export interface CommandDef {
	label: string;
	keys?: string;
	aliases?: string[];
	/** Handled by the browser's own clipboard events instead of the keymap. */
	native?: boolean;
	enabled?: () => boolean;
	checked?: () => boolean;
	run: () => void | Promise<void>;
}

export interface FontDef {
	name: string;
	/** Google Fonts family query (absent for system fonts). */
	google?: string;
}

export interface SavedState {
	artboard: string;
	settings?: Partial<Settings>;
}

export type Debounced<A extends unknown[]> = ((...args: A) => void) & { cancel(): void };

/** A child accepted by `S.h`: nodes, text, nested arrays; null/undefined/false are skipped. */
export type HChild = Node | string | number | null | undefined | false | HChild[];

/** Attributes accepted by `S.h`. `on*` keys take listeners; `style` may be an object; `value` is set last. */
export type HAttrs = Record<string, unknown>;

export interface ColorApi {
	/** Any CSS color → "#rrggbbaa", or null when it is not a color. */
	toHex8(css: unknown): string | null;
	split(hex8: string | null | undefined): { hex: string; alpha: number };
	join(hex: string, alpha?: number): string;
	css(hex8: string | null | undefined): string;
}

export interface Studio {
	// ---------- State ----------
	artboard: HTMLElement;
	selection: Layer[];
	hover: Layer | null;
	tool: string;
	view: ViewState;
	settings: Settings;
	editingText: Layer | null;
	/** HTML of the last copied layers. */
	clipboard: string;
	/** Ids of collapsed groups in the layers panel. */
	collapsed: Set<string>;
	saveState: "saved" | "failed";
	history: History;
	commands: Map<string, CommandDef>;

	SVG_NS: string;
	ICONS: Record<string, string>;
	FONTS: FontDef[];
	GOOGLE_FONTS: Record<string, string>;
	ARTBOARD_BASE_CSS: string;
	color: ColorApi;

	// ---------- DOM helpers ----------
	/** querySelector for elements that are known to exist (the studio shell); throws otherwise. */
	$<T extends Element = HTMLElement>(sel: string, root?: ParentNode): T;
	$$<T extends Element = HTMLElement>(sel: string, root?: ParentNode): T[];
	h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: HAttrs | null, ...children: HChild[]): HTMLElementTagNameMap[K];
	icon(name: string, size?: number): HTMLSpanElement;

	// ---------- Numbers & strings ----------
	round(n: number, d?: number): number;
	clamp(n: number, lo: number, hi: number): number;
	px(n: number): string;
	escapeHtml(s: unknown): string;
	escapeAttr(s: unknown): string;
	debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): Debounced<A>;
	splitTopLevel(str: unknown, sep: string): string[];

	// ---------- Events & rendering ----------
	on<K extends keyof StudioEvents>(name: K, fn: (...args: StudioEvents[K]) => void): void;
	emit<K extends keyof StudioEvents>(name: K, ...args: StudioEvents[K]): void;
	invalidate(parts?: RenderPart | RenderPart[]): void;

	// ---------- Selection ----------
	getSelection(): Layer[];
	setSelection(els: Iterable<Layer | null | undefined>): void;

	// ---------- Document ----------
	cleanClone<T extends Element>(el: T): T;
	parseFragment(html: string): DocumentFragment;
	cleanWhitespace(root: Element): void;
	applyArtboardHTML(html: string): void;
	uid(): string;
	ensureIds(): void;
	findLayer(id: string | null | undefined): Layer | null;

	// ---------- History ----------
	snapshot(): string;
	resetHistory(): void;
	commit(): void;
	restoreArtboard(html: string): void;
	undo(): void;
	redo(): void;
	loadDocument(html: string): void;

	// ---------- Persistence ----------
	saveNow(): Promise<void>;
	scheduleSave: Debounced<[]>;
	saveSettings(): void;
	loadSaved(): Promise<SavedState | null>;

	// ---------- Commands ----------
	command(id: string, def: CommandDef): void;
	run(id: string): boolean;

	// ---------- Feedback & files ----------
	toast(message: string, kind?: "info" | "warn" | "error"): void;
	download(filename: string, data: string | Blob | BlobPart, type?: string): void;
	pickFiles(accept: string, multiple?: boolean): Promise<File[]>;
	readAsDataURL(blob: Blob): Promise<string>;

	// ---------- Fonts ----------
	fontUrl(name: string): string;
	loadFonts(): void;
	fontFamilies(value: string | null | undefined): string[];
	primaryFont(value: string | null | undefined): string;
	usedGoogleFonts(root: Element): string[];
}

// The remaining members are attached by the other modules (see the header comment).
export const S = {
	artboard: null as unknown as HTMLElement, // set by startApp() before anything reads it
	selection: [],
	hover: null,
	tool: "select",
	view: { zoom: 1, panX: 0, panY: 0 },
	settings: {
		snapObjects: true,
		snapGrid: false,
		showGrid: false,
		gridSize: 10,
		codeOpen: true,
		codeHeight: 280,
		liveCode: true,
		codeTab: "element",
		constrain: false,
		agentOpen: true,
		brand: null,
	},
	editingText: null,
	clipboard: "",
	collapsed: new Set<string>(),
	saveState: "saved",
} as Partial<Studio> as Studio;

S.SVG_NS = "http://www.w3.org/2000/svg";

// ---------- DOM helpers ----------
S.$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => {
	const el = root.querySelector<T>(sel);
	if (!el) throw new Error(`Design Studio: missing element ${sel}`);
	return el;
};
S.$$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

S.h = (tag, attrs = {}, ...children) => {
	const node = document.createElement(tag);
	let value: unknown;
	for (const [k, v] of Object.entries(attrs || {})) {
		if (v == null || v === false) continue;
		if (k === "value") value = v;
		else if (k === "class") node.className = String(v);
		else if (k === "html") node.innerHTML = String(v);
		else if (k === "dataset") Object.assign(node.dataset, v);
		else if (k === "style" && typeof v === "object") {
			for (const [prop, val] of Object.entries(v as Record<string, string>)) {
				if (prop.startsWith("--")) node.style.setProperty(prop, val);
				else
					node.style.setProperty(
						prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`),
						val,
					);
			}
		} else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v as EventListener);
		else node.setAttribute(k, v === true ? "" : String(v));
	}
	const append = (c: HChild) => {
		if (Array.isArray(c)) c.forEach(append);
		else if (c != null && c !== false) node.append(typeof c === "number" ? String(c) : c);
	};
	children.forEach(append);
	// Set last, so a <select>'s options exist before its value is chosen. Covers input, select, textarea, option…
	if (value !== undefined && "value" in node) node.value = String(value);
	return node;
};

// ---------- Numbers & strings ----------
S.round = (n, d = 2) => {
	const f = 10 ** d;
	return Math.round(n * f) / f + 0; // + 0 turns -0 into 0
};
S.clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
S.px = (n) => `${S.round(n)}px`;
S.escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
S.escapeAttr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

S.debounce = <A extends unknown[]>(fn: (...args: A) => void, ms: number) => {
	let timer: number | undefined;
	const d = ((...args: A) => {
		clearTimeout(timer);
		timer = window.setTimeout(() => fn(...args), ms);
	}) as Debounced<A>;
	d.cancel = () => clearTimeout(timer);
	return d;
};

// Splits on a separator (" " = any whitespace) while ignoring separators inside (...) and quotes.
S.splitTopLevel = (str, sep) => {
	const out: string[] = [];
	let depth = 0;
	let quote: string | null = null;
	let cur = "";
	for (const ch of String(str)) {
		if (quote) {
			cur += ch;
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			cur += ch;
			continue;
		}
		if (ch === "(") depth++;
		else if (ch === ")") depth--;
		const isSep = sep === " " ? /\s/.test(ch) : ch === sep;
		if (depth === 0 && isSep) {
			if (cur.trim()) out.push(cur.trim());
			cur = "";
			continue;
		}
		cur += ch;
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
};

// ---------- Icons ----------
S.ICONS = {
	select: '<path d="M5 3l14 8-6.5 1.8L9.7 19z"/>',
	hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>',
	rect: '<rect x="4" y="4" width="16" height="16" rx="1.5"/>',
	ellipse: '<circle cx="12" cy="12" r="8.5"/>',
	line: '<path d="M5 19L19 5"/>',
	text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
	image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
	shapes: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/>',
	vector:
		'<path d="M12 19l7-7 3 3-7 7z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18z"/><path d="M2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>',
	group: '<rect x="3" y="7" width="12" height="12" rx="1.5"/><rect x="9" y="3" width="12" height="12" rx="1.5"/>',
	html: '<path d="M8 6l-6 6 6 6M16 6l6 6-6 6"/>',
	eye: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
	eyeOff: '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>',
	lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
	unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.8"/>',
	close: '<path d="M6 6l12 12M18 6L6 18"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	minus: '<path d="M5 12h14"/>',
	trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
	chevronDown: '<path d="M6 9l6 6 6-6"/>',
	chevronRight: '<path d="M9 6l6 6-6 6"/>',
	alignLeft: '<path d="M4 3v18"/><rect x="8" y="6" width="12" height="4" rx="1"/><rect x="8" y="14" width="7" height="4" rx="1"/>',
	alignHCenter: '<path d="M12 3v18"/><rect x="5" y="6" width="14" height="4" rx="1"/><rect x="8" y="14" width="8" height="4" rx="1"/>',
	alignRight: '<path d="M20 3v18"/><rect x="4" y="6" width="12" height="4" rx="1"/><rect x="9" y="14" width="7" height="4" rx="1"/>',
	alignTop: '<path d="M3 4h18"/><rect x="6" y="8" width="4" height="12" rx="1"/><rect x="14" y="8" width="4" height="7" rx="1"/>',
	alignVMiddle: '<path d="M3 12h18"/><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="8" width="4" height="8" rx="1"/>',
	alignBottom: '<path d="M3 20h18"/><rect x="6" y="4" width="4" height="12" rx="1"/><rect x="14" y="9" width="4" height="7" rx="1"/>',
	distH: '<path d="M4 3v18M20 3v18"/><rect x="9" y="7" width="6" height="10" rx="1"/>',
	distV: '<path d="M3 4h18M3 20h18"/><rect x="7" y="9" width="10" height="6" rx="1"/>',
	flipH: '<path d="M12 3v18"/><path d="M8 7l-5 5 5 5z"/><path d="M16 7l5 5-5 5z"/>',
	flipV: '<path d="M3 12h18"/><path d="M7 8l5-5 5 5z"/><path d="M7 16l5 5 5-5z"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
	rotate: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
	textLeft: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
	textCenter: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
	textRight: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
	textJustify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
	italic: '<path d="M19 4h-9M14 20H5M15 4L9 20"/>',
	underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4M4 21h16"/>',
	strike:
		'<path d="M16 6c-.5-1.5-2-2-4-2-2.5 0-4 1.2-4 3 0 1.3.7 2.2 2 2.8M14 14.5c1.3.6 2 1.4 2 2.5 0 2-1.8 3-4 3-2.3 0-3.7-.8-4.3-2.5M4 12h16"/>',
	logo: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 8l4 2.3v4.4L12 17l-4-2.3v-4.4z"/>',
	code: '<path d="M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16"/>',
	upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
	sparkles:
		'<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
	sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
};

S.icon = (name, size = 16) => {
	const span = document.createElement("span");
	span.className = "icon";
	span.innerHTML =
		`<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
		`stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${S.ICONS[name] || ""}</svg>`;
	return span;
};

// ---------- Colors (stored as #rrggbb or #rrggbbaa) ----------
// The 2D context normalizes any CSS color; created lazily so importing the engine has no side effects.
let colorCtx: CanvasRenderingContext2D | null = null;
const getColorCtx = () => {
	colorCtx ??= document.createElement("canvas").getContext("2d");
	if (!colorCtx) throw new Error("Design Studio needs a 2D canvas to parse colors.");
	return colorCtx;
};
const hex2 = (n: number) =>
	Math.round(S.clamp(n, 0, 255))
		.toString(16)
		.padStart(2, "0");

S.color = {
	toHex8(input) {
		if (input == null) return null;
		const css = String(input).trim();
		if (!css) return null;
		if (css.toLowerCase() === "transparent") return "#00000000";
		const ctx = getColorCtx();
		ctx.fillStyle = "#000000";
		ctx.fillStyle = css;
		const a = String(ctx.fillStyle);
		ctx.fillStyle = "#ffffff";
		ctx.fillStyle = css;
		if (a !== String(ctx.fillStyle)) return null; // invalid colors leave the previous value in place
		if (a[0] === "#") return `${a.toLowerCase()}ff`;
		const m = /rgba?\(([^)]+)\)/.exec(a);
		if (!m) return null;
		const p = m[1]
			.split(/[\s,/]+/)
			.filter(Boolean)
			.map(parseFloat);
		return `#${hex2(p[0])}${hex2(p[1])}${hex2(p[2])}${hex2((p[3] ?? 1) * 255)}`;
	},
	split(hex8) {
		const h = hex8 || "#000000ff";
		return { hex: h.slice(0, 7), alpha: h.length >= 9 ? Number.parseInt(h.slice(7, 9), 16) / 255 : 1 };
	},
	join(hex, alpha = 1) {
		return alpha >= 0.999 ? hex.toLowerCase() : hex.toLowerCase() + hex2(alpha * 255);
	},
	css(hex8) {
		const { hex, alpha } = S.color.split(hex8);
		return S.color.join(hex, alpha);
	},
};

// ---------- Events & render scheduling ----------
type Listener = (...args: never[]) => void;
const listeners = new Map<keyof StudioEvents, Listener[]>();
S.on = (name, fn) => {
	const list = listeners.get(name) ?? [];
	list.push(fn as Listener);
	listeners.set(name, list);
};
S.emit = (name, ...args) => {
	for (const fn of listeners.get(name) ?? []) {
		try {
			(fn as (...a: typeof args) => void)(...args);
		} catch (err) {
			console.error(err);
		}
	}
};

const ALL_PARTS: RenderPart[] = ["layers", "props", "code", "overlay", "status"];
let pendingParts: Set<RenderPart> | null = null;
let raf = 0;
// Panels re-render on the next frame; pass a subset of parts for cheap updates (e.g. while dragging).
S.invalidate = (parts = ALL_PARTS) => {
	pendingParts ||= new Set();
	for (const p of Array.isArray(parts) ? parts : [parts]) pendingParts.add(p);
	if (raf) return;
	raf = requestAnimationFrame(() => {
		raf = 0;
		const p = pendingParts ?? new Set<RenderPart>();
		pendingParts = null;
		S.emit("render", p);
	});
};

// ---------- Selection ----------
const isLiveLayer = (el: Layer | null | undefined): el is Layer => !!el && el.isConnected && el !== S.artboard && S.artboard.contains(el);

S.getSelection = () => {
	S.selection = S.selection.filter(isLiveLayer);
	return S.selection;
};

S.setSelection = (els) => {
	const next = [...new Set(els)].filter(isLiveLayer);
	if (S.editingText && !next.includes(S.editingText)) S.finishTextEdit();
	S.selection = next;
	S.emit("selection");
	S.invalidate();
};

// ---------- Document parsing ----------
const EDITOR_ATTRS = ["contenteditable", "spellcheck"];

// Deep clone without editor-only attributes (used for history, code view and export).
S.cleanClone = <T extends Element>(el: T) => {
	const c = el.cloneNode(true) as T;
	for (const n of [c, ...c.querySelectorAll("[contenteditable], [spellcheck]")]) {
		for (const a of EDITOR_ATTRS) n.removeAttribute(a);
	}
	return c;
};

S.parseFragment = (html) => {
	const t = document.createElement("template");
	t.innerHTML = html;
	return t.content;
};

// Removes indentation-only text nodes between layers (code formatting must not change layout).
S.cleanWhitespace = (root) => {
	const isContainer = root === S.artboard || (root instanceof HTMLElement && root.dataset.type === "group");
	const containers = [...(isContainer ? [root] : []), ...root.querySelectorAll('[data-type="group"]')];
	for (const c of containers) {
		for (const n of [...c.childNodes]) if (n.nodeType === Node.TEXT_NODE && !n.textContent?.trim()) n.remove();
	}
};

S.applyArtboardHTML = (html) => {
	const frag = S.parseFragment(String(html).trim());
	const roots = [...frag.children];
	if (roots.length !== 1) throw new Error("The artboard code must contain exactly one root element.");
	const root = roots[0];
	const ab = S.artboard;
	for (const a of [...ab.attributes]) ab.removeAttribute(a.name);
	for (const a of [...root.attributes]) ab.setAttribute(a.name, a.value);
	ab.id = "artboard";
	ab.replaceChildren(...root.childNodes);
	S.cleanWhitespace(ab);
	S.ensureIds();
};

// ---------- Layer ids ----------
let idCounter = 0;
S.uid = () => {
	let id: string;
	do id = `layer-${++idCounter}`;
	while (S.artboard?.querySelector(`#${id}`));
	return id;
};

S.ensureIds = () => {
	const seen = new Set<string>();
	for (const el of S.allLayers()) {
		if (!el.id || seen.has(el.id) || el.id === "artboard") el.id = S.uid();
		seen.add(el.id);
	}
};

S.findLayer = (id) => (id ? S.artboard.querySelector<HTMLElement>(`#${CSS.escape(id)}`) : null);

// ---------- History ----------
S.history = { undo: [], redo: [], current: null };
S.snapshot = () => S.cleanClone(S.artboard).outerHTML;

S.resetHistory = () => {
	S.history = { undo: [], redo: [], current: S.snapshot() };
	S.emit("history");
};

// Records an undo step (if anything changed), autosaves and refreshes every panel.
S.commit = () => {
	S.normalizeLayerBoxes();
	S.normalizeGroups();
	const snap = S.snapshot();
	const h = S.history;
	if (snap !== h.current) {
		if (h.current != null) h.undo.push(h.current);
		if (h.undo.length > 150) h.undo.shift();
		h.redo.length = 0;
		h.current = snap;
		S.scheduleSave();
		S.emit("history");
	}
	S.invalidate();
};

S.restoreArtboard = (html) => {
	const ids = S.getSelection().map((e) => e.id);
	S.applyArtboardHTML(html);
	S.selection = ids.map(S.findLayer).filter((el): el is Layer => !!el);
	S.scheduleSave();
	S.emit("history");
	S.emit("selection");
	S.emit("document");
	S.invalidate();
};

S.undo = () => {
	const h = S.history;
	const prev = h.undo.pop();
	if (prev == null) return;
	S.finishTextEdit();
	if (h.current != null) h.redo.push(h.current);
	h.current = prev;
	S.restoreArtboard(prev);
};

S.redo = () => {
	const h = S.history;
	const next = h.redo.pop();
	if (next == null) return;
	S.finishTextEdit();
	if (h.current != null) h.undo.push(h.current);
	h.current = next;
	S.restoreArtboard(next);
};

// Replaces the whole document (open / new / template) and starts a fresh history.
S.loadDocument = (html) => {
	S.finishTextEdit();
	S.applyArtboardHTML(html);
	S.selection = [];
	S.collapsed.clear();
	S.resetHistory();
	S.scheduleSave();
	S.emit("selection");
	S.emit("document");
	S.invalidate();
	S.zoomToFit?.();
};

// ---------- Persistence ----------
// The document is autosaved to IndexedDB: localStorage caps out around 5 MB, which a single embedded
// photo can exceed. Older versions saved to localStorage; that copy is read once and then removed.
const DB_NAME = "design-studio";
const DB_STORE = "kv";
const DOC_KEY = "document";
const LEGACY_KEY = "design-studio-v1";

const DB_OPEN_TIMEOUT_MS = 4000;

let dbPromise: Promise<IDBDatabase> | null = null;
/**
 * Opens the autosave database. Another tab deleting or upgrading it can leave an open request waiting
 * indefinitely, so opening times out (startup then falls back to the template) and is retried next time.
 */
function openDb(): Promise<IDBDatabase> {
	if (!dbPromise) {
		const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
		const fail = (err: unknown) => {
			dbPromise = null;
			reject(err);
		};
		const timer = setTimeout(
			() => fail(new Error("The browser's storage is busy (another studio tab may be using it).")),
			DB_OPEN_TIMEOUT_MS,
		);
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
		req.onsuccess = () => {
			clearTimeout(timer);
			const db = req.result;
			// Let other tabs upgrade or delete the database instead of blocking them; reopen on next use.
			db.onversionchange = () => {
				db.close();
				dbPromise = null;
			};
			resolve(db);
		};
		req.onerror = () => {
			clearTimeout(timer);
			fail(req.error);
		};
		dbPromise = promise;
	}
	return dbPromise;
}

async function withStore<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const tx = (await openDb()).transaction(DB_STORE, mode);
	const req = op(tx.objectStore(DB_STORE));
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	tx.oncomplete = () => resolve(req.result);
	tx.onerror = tx.onabort = () => reject(tx.error);
	return promise;
}

S.saveNow = async () => {
	try {
		const state: SavedState = { artboard: S.history.current ?? S.snapshot(), settings: S.settings };
		await withStore("readwrite", (store) => store.put(state, DOC_KEY));
		localStorage.removeItem(LEGACY_KEY);
		S.saveState = "saved";
	} catch (err) {
		S.saveState = "failed";
		console.warn("Autosave failed", err);
	}
	S.invalidate("status");
};
S.scheduleSave = S.debounce(() => void S.saveNow(), 400);
S.saveSettings = () => S.scheduleSave();

const isSavedState = (v: unknown): v is SavedState => !!v && typeof v === "object" && "artboard" in v && typeof v.artboard === "string";

S.loadSaved = async () => {
	try {
		const saved: unknown = await withStore("readonly", (store) => store.get(DOC_KEY));
		if (isSavedState(saved)) return saved;
		const legacy = localStorage.getItem(LEGACY_KEY);
		const parsed: unknown = legacy ? JSON.parse(legacy) : null;
		return isSavedState(parsed) ? parsed : null;
	} catch (err) {
		console.warn("Couldn't read the saved design", err);
		return null;
	}
};

// ---------- Commands ----------
S.commands = new Map();
S.command = (id, def) => {
	S.commands.set(id, def);
};
S.run = (id) => {
	const c = S.commands.get(id);
	if (!c || (c.enabled && !c.enabled())) return false;
	void c.run();
	return true;
};

// ---------- Feedback & files ----------
S.toast = (message, kind = "info") => {
	const host = S.$("#toasts");
	const t = S.h("div", { class: `toast ${kind}` }, message);
	host.append(t);
	setTimeout(
		() => {
			t.classList.add("leaving");
			setTimeout(() => t.remove(), 250);
		},
		kind === "error" ? 5000 : 2600,
	);
};

S.download = (filename, data, type = "application/octet-stream") => {
	const url =
		typeof data === "string" && data.startsWith("data:")
			? data
			: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
	const a = S.h("a", { href: url, download: filename });
	document.body.append(a);
	a.click();
	a.remove();
	if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 2000);
};

S.pickFiles = (accept, multiple = false) => {
	const { promise, resolve } = Promise.withResolvers<File[]>();
	const input = S.h("input", { type: "file", accept, multiple });
	input.addEventListener("change", () => resolve([...(input.files ?? [])]));
	input.addEventListener("cancel", () => resolve([]));
	input.click();
	return promise;
};

S.readAsDataURL = (blob) => {
	const { promise, resolve, reject } = Promise.withResolvers<string>();
	const r = new FileReader();
	r.onload = () => resolve(String(r.result));
	r.onerror = () => reject(r.error);
	r.readAsDataURL(blob);
	return promise;
};

// ---------- Fonts ----------
S.FONTS = [
	{ name: "Anton", google: "Anton" },
	{ name: "Archivo Black", google: "Archivo+Black" },
	{ name: "Barlow Condensed", google: "Barlow+Condensed:wght@400;600;800" },
	{ name: "Bebas Neue", google: "Bebas+Neue" },
	{ name: "DM Serif Display", google: "DM+Serif+Display" },
	{ name: "Inter", google: "Inter:wght@100..900" },
	{ name: "Lato", google: "Lato:wght@400;700;900" },
	{ name: "Montserrat", google: "Montserrat:wght@100..900" },
	{ name: "Oswald", google: "Oswald:wght@200..700" },
	{ name: "Pacifico", google: "Pacifico" },
	{ name: "Permanent Marker", google: "Permanent+Marker" },
	{ name: "Playfair Display", google: "Playfair+Display:wght@400..900" },
	{ name: "Poppins", google: "Poppins:wght@400;600;700;900" },
	{ name: "Raleway", google: "Raleway:wght@100..900" },
	{ name: "Roboto", google: "Roboto:wght@100..900" },
	{ name: "Space Grotesk", google: "Space+Grotesk:wght@300..700" },
	{ name: "Arial" },
	{ name: "Georgia" },
	{ name: "Impact" },
	{ name: "Courier New" },
	{ name: "Times New Roman" },
	{ name: "Trebuchet MS" },
	{ name: "Verdana" },
];
S.GOOGLE_FONTS = Object.fromEntries(S.FONTS.flatMap((f) => (f.google ? [[f.name, f.google]] : [])));
S.fontUrl = (name) => `https://fonts.googleapis.com/css2?family=${S.GOOGLE_FONTS[name]}&display=swap`;

// One <link> per family so a single unavailable family can't break the others.
S.loadFonts = () => {
	for (const name of Object.keys(S.GOOGLE_FONTS)) {
		document.head.append(S.h("link", { rel: "stylesheet", crossorigin: "anonymous", href: S.fontUrl(name) }));
	}
};

S.fontFamilies = (value) => S.splitTopLevel(value || "", ",").map((f) => f.trim().replace(/^['"]|['"]$/g, ""));
S.primaryFont = (value) => S.fontFamilies(value)[0] || "";

S.usedGoogleFonts = (root) => {
	const used = new Set<string>();
	for (const el of [root, ...root.querySelectorAll("[style]")]) {
		if (!(el instanceof HTMLElement)) continue;
		for (const f of S.fontFamilies(el.style.fontFamily)) if (S.GOOGLE_FONTS[f]) used.add(f);
	}
	return [...used];
};

// Shared by the editor and exported files so the artboard renders identically in both.
S.ARTBOARD_BASE_CSS = [
	"#artboard { position: relative; overflow: hidden; flex: none; font-family: Arial, Helvetica, sans-serif; font-size: 16px; line-height: normal; color: #000; }",
	"#artboard [hidden] { display: none !important; }",
].join("\n");
