/* Design Studio: the design_* tools the agent calls. They run here, against the live document, so every
   change goes through the normal model (undo, autosave, panels, code view). Each returns { text, images? }. */
import { type Layer, S } from "../engine/core";
import type { AlignMode, ArrangeMode, Bounds } from "../engine/model";

/** An image attached to a tool result (base64 data without the data: prefix). */
export interface ToolImage {
	data: string;
	mimeType: string;
}

/** What a design_* tool returns to the agent. */
export interface ToolResult {
	text: string;
	images?: ToolImage[];
}

declare module "../engine/core" {
	interface Studio {
		/** Runs the design_* tool `name` with the (untrusted, JSON) `args` sent by the agent server. */
		runAgentTool(name: string, args: unknown): Promise<ToolResult>;
	}
}

// ---------- Argument parsing (tool args are untrusted JSON) ----------
type Json = Record<string, unknown>;

/** The package's JSON-object guard (fields stay `unknown`; check each one before use). */
export const isRecord = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
export const optString = (v: unknown) => (typeof v === "string" ? v : undefined);
const optBool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
// Numbers may arrive as numeric strings.
const optNumber = (v: unknown) => {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
	return Number.isFinite(n) ? n : undefined;
};
const idList = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);

/** Where new layers go: before/after a layer, or appended to a group (default: the artboard). */
interface InsertTarget {
	parent_id?: string;
	before_id?: string;
	after_id?: string;
}
const insertTarget = (a: Json): InsertTarget => ({
	parent_id: optString(a.parent_id),
	before_id: optString(a.before_id),
	after_id: optString(a.after_id),
});

interface ReadArgs {
	include_html: boolean;
}
interface RenderArgs {
	max_size: number;
	annotate: boolean;
	layer_id?: string;
}
interface WriteArgs {
	html: string;
}
interface InsertArgs extends InsertTarget {
	html: string;
}
interface ReplaceArgs {
	id: string;
	html: string;
}
interface LayerChange {
	id: string;
	style: Json;
	text?: string;
	name?: string;
	attributes: Json;
}
interface UpdateArgs {
	changes: LayerChange[];
}
interface DeleteArgs {
	ids: string[];
}
interface ArrangeArgs {
	ids: string[];
	action: string;
}
interface ArtboardArgs {
	width?: number;
	height?: number;
	name?: string;
	background?: string;
	clip?: boolean;
}
interface AddImageArgs extends InsertTarget {
	data_url: string;
	x?: number;
	y?: number;
	width?: number;
	height?: number;
	fit: string;
	radius?: number;
	name?: string;
}
interface UndoArgs {
	steps: number;
}

const layerChange = (v: unknown): LayerChange => {
	const c: Json = isRecord(v) ? v : {};
	return {
		id: String(c.id),
		style: isRecord(c.style) ? c.style : {},
		text: optString(c.text),
		name: optString(c.name),
		attributes: isRecord(c.attributes) ? c.attributes : {},
	};
};

const ARRANGE_MODES: readonly string[] = ["front", "back", "forward", "backward"] satisfies ArrangeMode[];
const ALIGN_MODES: readonly string[] = ["left", "hcenter", "right", "top", "vmiddle", "bottom"] satisfies AlignMode[];
const isArrangeMode = (s: string): s is ArrangeMode => ARRANGE_MODES.includes(s);
const isAlignMode = (s: string): s is AlignMode => ALIGN_MODES.includes(s);

// ---------- Helpers ----------
const r1 = (n: number) => Math.round(n * 10) / 10;

function need(id: string): Layer {
	if (id === "artboard") return S.artboard;
	const el = S.findLayer(id);
	if (!el) throw new Error(`No layer with id "${id}". Call design_read to see the current ids.`);
	return el;
}

function context2d(canvas: HTMLCanvasElement, settings?: CanvasRenderingContext2DSettings) {
	const ctx = canvas.getContext("2d", settings);
	if (!ctx) throw new Error("The browser couldn't create a 2D canvas.");
	return ctx;
}

function describeLayer(el: Layer, depth: number) {
	const g = S.getGeom(el);
	const type = S.typeOf(el);
	const parts = [`${"  ".repeat(depth)}- ${el.id} [${type}] "${S.nameOf(el)}"`, `x=${r1(g.x)} y=${r1(g.y)} w=${r1(g.w)} h=${r1(g.h)}`];
	if (g.rot) parts.push(`rot=${g.rot}°`);
	if (g.sx < 0 || g.sy < 0) parts.push("flipped");
	if (el.hidden) parts.push("hidden");
	if (el.hasAttribute("data-locked")) parts.push("locked");
	if (type === "text") {
		const cs = getComputedStyle(el);
		parts.push(
			`font="${S.primaryFont(cs.fontFamily)}" ${cs.fontWeight} ${parseFloat(cs.fontSize)}px`,
			`text=${JSON.stringify((el.textContent ?? "").slice(0, 120))}`,
		);
	}
	return parts.join(" ");
}

function layerTree() {
	const lines: string[] = [];
	const walk = (container: Element, depth: number) => {
		for (const el of S.layerChildren(container)) {
			lines.push(describeLayer(el, depth));
			if (S.isGroup(el)) walk(el, depth + 1);
		}
	};
	walk(S.artboard, 0);
	return lines.length ? lines.join("\n") : "(no layers yet)";
}

function artboardLine() {
	const { w, h } = S.artboardSize();
	const st = S.artboard.style;
	const bg = st.backgroundImage && st.backgroundImage !== "none" ? st.backgroundImage : st.backgroundColor || "none (transparent)";
	return `Artboard "${S.artboard.dataset.name || "Untitled"}": ${w}×${h}px, background: ${bg}, clips content: ${st.overflow === "visible" ? "no" : "yes"}`;
}

function selectionLine() {
	const sel = S.getSelection();
	return sel.length ? `User's selection: ${sel.map((e) => `${e.id} ("${S.nameOf(e)}")`).join(", ")}` : "User's selection: nothing";
}

// Problems worth reporting right after a write (cheap, structural).
function structuralWarnings(roots: Element[]) {
	const warnings: string[] = [];
	for (const el of roots.flatMap((r) => [r, ...r.querySelectorAll("*")])) {
		if (!S.isLayer(el)) continue;
		const pos = getComputedStyle(el).position;
		if (pos !== "absolute" && pos !== "fixed")
			warnings.push(`${el.id} is not absolutely positioned (position: ${pos}); add position: absolute with left/top.`);
		if (!el.dataset.type) warnings.push(`${el.id} has no data-type; it is treated as an html layer.`);
	}
	for (const img of roots.flatMap((r) => [...(r.matches("img") ? [r] : []), ...r.querySelectorAll("img")])) {
		const src = img.getAttribute("src") || "";
		if (/^https?:/i.test(src))
			warnings.push(
				`${img.id || "an <img>"} loads ${src.slice(0, 80)} directly; use design_add_image so the image is embedded and exports work.`,
			);
	}
	return warnings.length ? `\nWarnings:\n${warnings.map((w) => `- ${w}`).join("\n")}` : "";
}

const commitAndReport = (roots: Element[], text: string): ToolResult => {
	S.ensureIds();
	S.commit();
	return { text: `${text}${structuralWarnings(roots)}\n\nLayers now:\n${layerTree()}` };
};

function insertNodes(nodes: Element[], { parent_id, before_id, after_id }: InsertTarget) {
	if (before_id) need(before_id).before(...nodes);
	else if (after_id) need(after_id).after(...nodes);
	else {
		const parent = parent_id ? need(parent_id) : S.artboard;
		if (parent !== S.artboard && !S.isGroup(parent)) throw new Error(`${parent_id} is not a group.`);
		parent.append(...nodes);
	}
}

// ---------- Rendering helpers ----------
const LABEL_COLORS = ["#ff2d55", "#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#64d2ff", "#ffd60a", "#ff375f"];

function annotate(ctx: CanvasRenderingContext2D, scale: number, offsetX = 0, offsetY = 0) {
	const layers = S.allLayers().filter((el) => !S.isHidden(el));
	ctx.save();
	ctx.lineWidth = 2;
	ctx.font = "600 12px Inter, Arial, sans-serif";
	layers.forEach((el, i) => {
		const color = LABEL_COLORS[i % LABEL_COLORS.length];
		const q = S.quad(el).map((p) => ({ x: p.x * scale - offsetX, y: p.y * scale - offsetY }));
		ctx.strokeStyle = color;
		ctx.setLineDash(S.isGroup(el) ? [6, 4] : []);
		ctx.beginPath();
		q.forEach((p, k) => {
			if (k) ctx.lineTo(p.x, p.y);
			else ctx.moveTo(p.x, p.y);
		});
		ctx.closePath();
		ctx.stroke();
		const label = el.id;
		const w = ctx.measureText(label).width + 8;
		const x = Math.min(...q.map((p) => p.x));
		const y = Math.min(...q.map((p) => p.y));
		ctx.fillStyle = color;
		ctx.fillRect(x, Math.max(0, y - 16), w, 16);
		ctx.fillStyle = "#fff";
		ctx.fillText(label, x + 4, Math.max(12, y - 4));
	});
	ctx.restore();
}

const jpegPayload = (canvas: HTMLCanvasElement): ToolImage => {
	const flat = document.createElement("canvas");
	flat.width = canvas.width;
	flat.height = canvas.height;
	const ctx = context2d(flat);
	ctx.fillStyle = "#ffffff"; // a transparent artboard would otherwise turn black in JPEG
	ctx.fillRect(0, 0, flat.width, flat.height);
	ctx.drawImage(canvas, 0, 0);
	return { data: flat.toDataURL("image/jpeg", 0.9).split(",")[1], mimeType: "image/jpeg" };
};

// ---------- Lint ----------
const luminance = ([r, g, b]: number[]) => {
	const c = [r, g, b].map((v) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: number[], b: number[]) => {
	const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (l1 + 0.05) / (l2 + 0.05);
};
// [r, g, b, alpha 0–1], or null when the value is not a plain color.
const parseRgba = (css: string) => {
	const hex = S.color.toHex8(css);
	if (!hex) return null;
	return [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16)).map((v, i) => (i === 3 ? v / 255 : v));
};
const GENERIC_FAMILIES = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "inherit"]);

async function lint() {
	const issues: string[] = [];
	const info: string[] = [];
	const { w: W, h: H } = S.artboardSize();
	const short = Math.min(W, H);
	const visible = S.allLayers().filter((el) => !S.isHidden(el));
	const texts = visible.filter((el) => S.typeOf(el) === "text");
	const bounds = new Map<Layer, Bounds>(visible.map((el) => [el, S.layerBounds(el)]));
	const boundsOf = (el: Layer) => bounds.get(el) ?? S.layerBounds(el);
	const isBackdrop = (b: Bounds) => b.w * b.h >= W * H * 0.8;

	// Contrast: render the design without text, then sample what sits behind each text layer.
	if (texts.length) {
		const scale = Math.min(1, 900 / Math.max(W, H));
		const canvas = await S.renderArtboardCanvas(scale, (node) => !(node instanceof HTMLElement && node.dataset.type === "text"));
		const ctx = context2d(canvas, { willReadFrequently: true });
		for (const el of texts) {
			const fg = parseRgba(getComputedStyle(el).color);
			if (!fg || fg[3] < 0.05) continue; // gradient or transparent text
			const b = boundsOf(el);
			const ratios: number[] = [];
			for (let i = 0; i < 6; i++) {
				for (let j = 0; j < 4; j++) {
					const x = Math.round((b.x + (b.w * (i + 0.5)) / 6) * scale);
					const y = Math.round((b.y + (b.h * (j + 0.5)) / 4) * scale);
					if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
					const [r, g, bl, a] = ctx.getImageData(x, y, 1, 1).data;
					const bg = [r, g, bl].map((v) => v * (a / 255) + 255 * (1 - a / 255)); // transparent artboard shows on white
					const text = fg.slice(0, 3).map((v, k) => v * fg[3] + bg[k] * (1 - fg[3]));
					ratios.push(contrast(text, bg));
				}
			}
			if (!ratios.length) continue;
			ratios.sort((a, b) => a - b);
			const worst = ratios[Math.floor(ratios.length * 0.2)];
			const size = parseFloat(getComputedStyle(el).fontSize);
			const large = size >= short * 0.035 || (size >= short * 0.028 && parseInt(getComputedStyle(el).fontWeight, 10) >= 700);
			const required = large ? 3 : 4.5;
			if (worst < required)
				issues.push(`${el.id} "${S.nameOf(el)}": low contrast ${worst.toFixed(2)}:1 against its background (needs ${required}:1).`);
		}
	}

	// Overlapping text layers.
	for (let i = 0; i < texts.length; i++) {
		for (let j = i + 1; j < texts.length; j++) {
			const a = boundsOf(texts[i]);
			const b = boundsOf(texts[j]);
			const ix = Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x));
			const iy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y));
			if (ix * iy > 0.12 * Math.min(a.w * a.h, b.w * b.h)) issues.push(`${texts[i].id} and ${texts[j].id}: text boxes overlap.`);
		}
	}

	for (const el of visible) {
		const b = boundsOf(el);
		const type = S.typeOf(el);
		if (b.w < 0.5 || b.h < 0.5) issues.push(`${el.id} "${S.nameOf(el)}" has no visible size (${r1(b.w)}×${r1(b.h)}).`);
		const outside = b.x < -2 || b.y < -2 || b.r > W + 2 || b.b > H + 2;
		if (outside && !isBackdrop(b) && el.parentElement === S.artboard) {
			issues.push(
				`${el.id} "${S.nameOf(el)}" extends outside the artboard (bounds ${r1(b.x)},${r1(b.y)} → ${r1(b.r)},${r1(b.b)}) and is clipped. Fine only for an intentional bleed.`,
			);
		}
		if (type === "text") {
			if (!(el.textContent ?? "").trim()) issues.push(`${el.id} is an empty text layer.`);
			const cs = getComputedStyle(el);
			const size = parseFloat(cs.fontSize);
			if (size < short * 0.018)
				issues.push(
					`${el.id} "${S.nameOf(el)}": ${size}px text is very small for a ${W}×${H} artboard; it will be hard to read when shown small.`,
				);
			const family = S.primaryFont(cs.fontFamily);
			if (family && !GENERIC_FAMILIES.has(family.toLowerCase())) {
				if (!S.FONTS.some((f) => f.name === family))
					issues.push(`${el.id}: font "${family}" isn't available; the browser falls back to another font. Use one of the listed fonts.`);
				else if (S.GOOGLE_FONTS[family] && !document.fonts.check(`16px "${family}"`))
					info.push(`${el.id}: font "${family}" is still loading.`);
			}
			if (el.style.width && el.scrollWidth > el.clientWidth + 1)
				issues.push(`${el.id}: a word is wider than the text box (${el.clientWidth}px); widen it or reduce the size.`);
		}
	}

	// Near-miss alignment between top-level layers (edges or centers 1–6px apart).
	const top = visible.filter((el) => el.parentElement === S.artboard && !isBackdrop(boundsOf(el)));
	const near: string[] = [];
	for (let i = 0; i < top.length; i++) {
		for (let j = i + 1; j < top.length; j++) {
			const a = boundsOf(top[i]);
			const b = boundsOf(top[j]);
			const deltas: [label: string, d: number][] = [
				["left edges", b.x - a.x],
				["horizontal centers", b.cx - a.cx],
				["right edges", b.r - a.r],
			];
			for (const [label, d] of deltas) {
				if (Math.abs(d) >= 1 && Math.abs(d) <= 6)
					near.push(`${top[i].id} and ${top[j].id}: ${label} are ${r1(Math.abs(d))}px apart (align them exactly?).`);
			}
		}
	}
	issues.push(...near.slice(0, 8));

	const content = top.map(boundsOf);
	const m = content.length
		? S.bounds(
				content.flatMap((b) => [
					{ x: b.x, y: b.y },
					{ x: b.r, y: b.b },
				]),
			)
		: null;
	if (m) {
		info.push(
			`Content margins (excluding full-bleed backgrounds): left ${r1(m.x)}, top ${r1(m.y)}, right ${r1(W - m.r)}, bottom ${r1(H - m.b)}.`,
		);
	}
	return { issues, info };
}

// ---------- Tools ----------
const TOOLS: Record<string, (args: Json) => Promise<ToolResult>> = {
	async design_read(args) {
		const { include_html }: ReadArgs = { include_html: args.include_html === undefined ? true : !!args.include_html };
		const fonts = S.FONTS.map((f) => f.name).join(", ");
		const parts = [
			artboardLine(),
			selectionLine(),
			"Layers (bottom to top; x/y are relative to the parent):",
			layerTree(),
			`Available fonts: ${fonts}`,
		];
		if (include_html) parts.push("Artboard HTML:", S.serializeArtboard());
		return { text: parts.join("\n\n") };
	},

	async design_render(args) {
		const {
			max_size,
			annotate: withLabels,
			layer_id,
		}: RenderArgs = {
			max_size: Number(args.max_size ?? 1024) || 1024,
			annotate: !!args.annotate,
			layer_id: optString(args.layer_id),
		};
		const size = S.clamp(max_size, 256, 1600);
		const { w: W, h: H } = S.artboardSize();
		if (!layer_id) {
			const scale = size / Math.max(W, H);
			const canvas = await S.renderArtboardCanvas(scale);
			if (withLabels) annotate(context2d(canvas), scale);
			return {
				text: `Rendered the ${W}×${H} artboard at ${canvas.width}×${canvas.height}px.${withLabels ? " Colored outlines are labeled with layer ids." : ""}`,
				images: [jpegPayload(canvas)],
			};
		}
		const b = S.layerBounds(need(layer_id));
		const pad = Math.max(b.w, b.h) * 0.15 + 8;
		const region = {
			x: Math.max(0, b.x - pad),
			y: Math.max(0, b.y - pad),
			r: Math.min(W, b.r + pad),
			b: Math.min(H, b.b + pad),
		};
		const rw = Math.max(1, region.r - region.x);
		const rh = Math.max(1, region.b - region.y);
		const scale = S.clamp(size / Math.max(rw, rh), 0.1, 4);
		const full = await S.renderArtboardCanvas(scale);
		const crop = document.createElement("canvas");
		crop.width = Math.round(rw * scale);
		crop.height = Math.round(rh * scale);
		const ctx = context2d(crop);
		ctx.drawImage(full, -region.x * scale, -region.y * scale);
		if (withLabels) annotate(ctx, scale, region.x * scale, region.y * scale);
		return {
			text: `Zoomed render of ${layer_id} with context: artboard region ${r1(region.x)},${r1(region.y)} → ${r1(region.r)},${r1(region.b)} at ${r1(scale)}×.`,
			images: [jpegPayload(crop)],
		};
	},

	async design_write(args) {
		const { html }: WriteArgs = { html: String(args.html) };
		const frag = S.parseFragment(html.trim());
		const roots = [...frag.children];
		if (roots.length === 1 && roots[0].id === "artboard") {
			S.applyArtboardHTML(html);
		} else {
			if (!roots.length) throw new Error("The HTML contains no elements.");
			S.artboard.replaceChildren(...frag.childNodes);
			S.cleanWhitespace(S.artboard);
		}
		S.collapsed.clear();
		S.setSelection([]);
		return commitAndReport(S.layerChildren(S.artboard), `Wrote the design. ${artboardLine()}`);
	},

	async design_insert(args) {
		const { html, ...target }: InsertArgs = { html: String(args.html), ...insertTarget(args) };
		const nodes = S.parseLayersCode(html);
		insertNodes(nodes, target);
		S.ensureIds();
		return commitAndReport(nodes, `Inserted ${nodes.map((n) => `${n.id} ("${S.nameOf(n)}")`).join(", ")}.`);
	},

	async design_replace(args) {
		const { id, html }: ReplaceArgs = { id: String(args.id), html: String(args.html) };
		const el = need(id);
		if (el === S.artboard) throw new Error("Use design_write to replace the artboard.");
		const nodes = S.parseLayersCode(html);
		if (nodes.length === 1 && !nodes[0].id) nodes[0].id = id;
		el.replaceWith(...nodes);
		S.ensureIds();
		return commitAndReport(nodes, `Replaced ${id} with ${nodes.map((n) => n.id).join(", ")}.`);
	},

	async design_update(args) {
		const { changes }: UpdateArgs = { changes: Array.isArray(args.changes) ? args.changes.map(layerChange) : [] };
		if (!changes.length) throw new Error("No changes given.");
		const done: string[] = [];
		const missing: string[] = [];
		for (const ch of changes) {
			const el = ch.id === "artboard" ? S.artboard : S.findLayer(ch.id);
			if (!el) {
				missing.push(ch.id);
				continue;
			}
			for (const [prop, value] of Object.entries(ch.style)) {
				const name = prop.startsWith("--") ? prop : prop.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
				if (value === null || value === "") el.style.removeProperty(name);
				else
					el.style.setProperty(
						name,
						typeof value === "number" && !/opacity|weight|z-index|line-height|flex|order/.test(name) ? `${value}px` : String(value),
					);
			}
			if (ch.text !== undefined) el.textContent = ch.text;
			if (ch.name !== undefined) el.dataset.name = ch.name;
			for (const [attr, value] of Object.entries(ch.attributes)) {
				if (attr === "id" || attr === "style") continue;
				if (value === null) el.removeAttribute(attr);
				else el.setAttribute(attr, String(value));
			}
			done.push(ch.id);
		}
		if (!done.length) throw new Error(`No layers found for ${missing.join(", ")}. Call design_read for current ids.`);
		S.commit();
		const lines = done.map((id) => {
			if (id === "artboard") return artboardLine();
			const el = S.findLayer(id);
			return el ? describeLayer(el, 0) : `- ${id} (removed)`;
		});
		return { text: `Updated:\n${lines.join("\n")}${missing.length ? `\nNot found: ${missing.join(", ")}` : ""}` };
	},

	async design_delete(args) {
		const { ids }: DeleteArgs = { ids: idList(args.ids) };
		const els = ids.map(need);
		S.deleteLayers(els);
		S.setSelection(S.getSelection());
		S.commit();
		return { text: `Deleted ${ids.join(", ")}.\n\nLayers now:\n${layerTree()}` };
	},

	async design_arrange(args) {
		const { ids, action }: ArrangeArgs = { ids: idList(args.ids), action: String(args.action ?? "") };
		const els = ids.map(need);
		if (!els.length) throw new Error("No layers given.");
		let result = "";
		const align = action.startsWith("align_") ? action.slice(6) : "";
		if (isArrangeMode(action)) S.arrange(els, action);
		else if (action === "group") {
			const g = S.groupLayers(els);
			if (!g) throw new Error("Layers must share the same parent to be grouped.");
			result = ` New group: ${g.id}.`;
		} else if (action === "ungroup") {
			const kids = S.ungroupLayers(els.filter(S.isGroup));
			result = ` Released: ${kids.map((k) => k.id).join(", ")}.`;
		} else if (isAlignMode(align)) S.alignLayers(els, align);
		else if (action === "distribute_horizontal") S.distributeLayers(els, "h");
		else if (action === "distribute_vertical") S.distributeLayers(els, "v");
		else if (action === "flip_horizontal") S.flipLayers(els, "h");
		else if (action === "flip_vertical") S.flipLayers(els, "v");
		else throw new Error(`Unknown action ${action}.`);
		S.commit();
		return { text: `Done: ${action}.${result}\n\nLayers now:\n${layerTree()}` };
	},

	async design_artboard(args) {
		const { width, height, name, background, clip }: ArtboardArgs = {
			width: optNumber(args.width),
			height: optNumber(args.height),
			name: optString(args.name),
			background: optString(args.background),
			clip: optBool(args.clip),
		};
		const st = S.artboard.style;
		if (width) st.width = S.px(width);
		if (height) st.height = S.px(height);
		if (name !== undefined) S.artboard.dataset.name = name;
		if (background !== undefined) {
			st.removeProperty("background");
			st.background = background;
		}
		if (clip === false) st.overflow = "visible";
		if (clip === true) st.removeProperty("overflow");
		S.commit();
		if (width || height) requestAnimationFrame(() => S.zoomToFit());
		return { text: artboardLine() };
	},

	async design_add_image(args) {
		const { data_url, x, y, width, height, fit, radius, name, ...target }: AddImageArgs = {
			data_url: String(args.data_url),
			x: optNumber(args.x),
			y: optNumber(args.y),
			width: optNumber(args.width),
			height: optNumber(args.height),
			fit: optString(args.fit) ?? "cover",
			radius: optNumber(args.radius),
			name: optString(args.name),
			...insertTarget(args),
		};
		const { src, w: iw, h: ih } = await S.prepareImage(data_url, 2400);
		const { w: W, h: H } = S.artboardSize();
		let w: number;
		let h: number;
		if (width && !height) [w, h] = [width, (width * ih) / iw];
		else if (height && !width) [w, h] = [(height * iw) / ih, height];
		else if (width && height) [w, h] = [width, height];
		else {
			const fitScale = Math.min((W * 0.6) / iw, (H * 0.6) / ih);
			[w, h] = [iw * fitScale, ih * fitScale];
		}
		const el = S.createLayer("image", { src, x: x ?? (W - w) / 2, y: y ?? (H - h) / 2, w, h, name: name || "Image" });
		el.style.objectFit = fit;
		if (radius) el.style.borderRadius = S.px(radius);
		insertNodes([el], target);
		S.commit();
		return {
			text: `Added image ${el.id} ("${S.nameOf(el)}"), source ${iw}×${ih}px, placed at ${r1(S.getGeom(el).x)},${r1(S.getGeom(el).y)} size ${r1(w)}×${r1(h)} (object-fit: ${fit}).`,
		};
	},

	async design_lint() {
		const { issues, info } = await lint();
		const head = issues.length ? `${issues.length} issue(s):\n${issues.map((i) => `- ${i}`).join("\n")}` : "No issues found.";
		return { text: `${head}${info.length ? `\n\nInfo:\n${info.map((i) => `- ${i}`).join("\n")}` : ""}` };
	},

	async design_undo(args) {
		const { steps }: UndoArgs = { steps: optNumber(args.steps) ?? 1 };
		const n = S.clamp(Math.round(steps), 1, 50);
		let done = 0;
		while (done < n && S.history.undo.length) {
			S.undo();
			done++;
		}
		return { text: `Undid ${done} step(s).\n\nLayers now:\n${layerTree()}` };
	},
};

S.runAgentTool = async (name, args) => {
	const fn = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
	if (!fn) throw new Error(`The studio doesn't know the tool ${name}.`);
	return fn(isRecord(args) ? args : {});
};
