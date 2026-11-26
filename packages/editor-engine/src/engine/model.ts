/* Design Studio: the document model. The artboard DOM *is* the document: every element child of the
   artboard (or of a group) is a layer, styled with inline CSS. Geometry is read from and written to that CSS. */
import { type Layer, S } from "./core";

/** Layer geometry: position relative to the parent, border-box size, rotation (deg) and flip/scale factors. */
export interface Geom {
	x: number;
	y: number;
	w: number;
	h: number;
	rot: number;
	sx: number;
	sy: number;
}

/** Axis-aligned bounds: left/top (x, y), right/bottom (r, b), size and center. */
export interface Bounds {
	x: number;
	y: number;
	r: number;
	b: number;
	w: number;
	h: number;
	cx: number;
	cy: number;
}

export interface Point {
	x: number;
	y: number;
}

export interface ShapeDef {
	label: string;
	viewBox: string;
	body: string;
}

export type LayerType = "rect" | "ellipse" | "line" | "text" | "image" | "vector" | "group" | "html";

export interface CreateLayerOptions {
	name?: string;
	/** Key of `S.SHAPES` (vector layers). */
	shape?: string;
	x?: number;
	y?: number;
	w?: number;
	h?: number;
	rot?: number;
	fill?: string;
	/** Font size in px (text layers). */
	size?: number;
	text?: string;
	src?: string;
	alt?: string;
	html?: string;
}

/** A layer's state captured by `S.captureStarts` before scaling. */
export interface ScaleStart {
	el: Layer;
	g: Geom;
	/** Artboard-space center. */
	c: DOMPoint;
	/** Computed font size in px. */
	fs: number;
}

export type ArrangeMode = "front" | "back" | "forward" | "backward";
export type AlignMode = "left" | "hcenter" | "right" | "top" | "vmiddle" | "bottom";
export type Axis = "h" | "v";
/** "above" | "below" (z-order relative to target) | "inside" (top of target group). */
export type MovePosition = "above" | "below" | "inside";

declare module "./core" {
	interface Studio {
		TYPE_LABELS: Record<string, string>;
		isGroup(el: Element | null | undefined): el is Layer;
		/** True for element children of the artboard or of a group layer. */
		isLayer(el: Element | null | undefined): el is Layer;
		layerChildren(container: Element): Layer[];
		allLayers(root?: Element): Layer[];
		/** The layer's `data-type`, else "image" for <img> and "html" for anything else. */
		typeOf(el: Layer): string;
		nameOf(el: Layer): string;
		isLocked(el: Layer): boolean;
		isHidden(el: Layer): boolean;
		/** Layers containing `target`, deepest first. Empty when target is outside the artboard. */
		layerChain(target: Element | null | undefined): Layer[];
		sortByDom(els: Iterable<Layer>): Layer[];
		/** Drops layers whose ancestor is also in the list (operating on both would apply changes twice). */
		topmostOnly(els: Layer[]): Layer[];
		parseTransform(t?: string): { rot: number; sx: number; sy: number };
		/** Position is relative to the parent (artboard or group); size is the border-box size. */
		getGeom(el: Layer): Geom;
		isTextAuto(el: Layer): boolean;
		/** Text layers never get a fixed height, and only get a width once they are in fixed-width mode. */
		setGeom(el: Layer, g: Partial<Geom>): void;
		/** null/undefined switches a text layer back to auto width. */
		setTextWidth(el: Layer, w: number | null | undefined): void;
		/** Local box -> parent coordinates (transform-origin is the box center). */
		localMatrix(el: Layer, g?: Geom, withFlip?: boolean): DOMMatrix;
		/** Parent coordinates -> artboard coordinates. */
		parentMatrix(el: Layer): DOMMatrix;
		worldMatrix(el: Layer): DOMMatrix;
		/** The 4 corners (tl, tr, br, bl) of a layer in artboard coordinates. */
		quad(el: Layer, withFlip?: boolean): DOMPoint[];
		quadInParent(el: Layer): DOMPoint[];
		/** Bounds of a point set; null when it is empty. */
		bounds(pts: Point[]): Bounds | null;
		layerBounds(el: Layer): Bounds;
		/** Bounds of the visible layers; null when none is visible. */
		selectionBounds(els: Layer[]): Bounds | null;
		worldCenter(el: Layer): DOMPoint;
		/** Converts an artboard-space delta into the layer's parent space. */
		toParentDelta(el: Layer, dx: number, dy: number): [number, number];
		moveBy(el: Layer, dx: number, dy: number): void;
		/** Moves a layer so its center lands on an artboard-space point. */
		placeCenter(el: Layer, c: Point): void;
		artboardSize(): { w: number; h: number };
		containerBounds(container: HTMLElement): Bounds;
		SHAPES: Record<string, ShapeDef>;
		vectorSvg(key: string): string;
		shapeAspect(key: string): number;
		SAMPLE_HTML: string;
		nextName(type: string, base?: string): string;
		createLayer(type: LayerType, o?: CreateLayerOptions): Layer;
		cloneLayer(el: Layer): Layer;
		duplicateLayers(els: Layer[], offset?: number): Layer[];
		deleteLayers(els: Iterable<Layer>): void;
		groupLayers(els: Layer[]): Layer | null;
		ungroupLayers(groups: Iterable<Layer>): Layer[];
		arrange(els: Layer[], mode: ArrangeMode): void;
		/** Single layer: aligns to its parent (artboard or group). Several: aligns to the selection bounds. */
		alignLayers(els: Layer[], mode: AlignMode): void;
		distributeLayers(els: Layer[], axis: Axis): void;
		flipLayers(els: Iterable<Layer>, axis: Axis): void;
		/** Scales what's inside a layer when it is resized: group children and (for uniform scaling) font sizes. */
		scaleContents(el: Layer, sx: number, sy: number): void;
		/** Scaling several layers about an artboard-space anchor. Capture once, then apply any number of times. */
		captureStarts(els: Layer[]): ScaleStart[];
		applyScale(starts: ScaleStart[], anchor: Point, sx: number, sy: number): void;
		/** Rewrites layers positioned with translate(), margins or right/bottom to plain left/top in the same place. */
		normalizeLayerBoxes(): void;
		/** Keeps group boxes fitted to their children and removes empty groups (rotated/flipped groups are left alone). */
		normalizeGroups(): void;
		/** Re-parents layers while keeping them in the same place on the artboard. */
		moveLayersTo(els: Layer[], target: Layer, position: MovePosition): void;
		/** Snapping candidates (artboard edges/center plus other layers' edges/centers). */
		snapTargets(exclude: Layer[]): { xs: number[]; ys: number[] };
	}
}

const NON_LAYER_TAGS = new Set(["STYLE", "SCRIPT", "TEMPLATE", "LINK", "META", "TITLE"]);

S.TYPE_LABELS = {
	rect: "Rectangle",
	ellipse: "Ellipse",
	line: "Line",
	text: "Text",
	image: "Image",
	vector: "Vector",
	group: "Group",
	html: "HTML",
};

// ---------- Layer tree ----------
S.isGroup = (el): el is Layer => el instanceof HTMLElement && el.dataset.type === "group";

S.isLayer = (el): el is Layer => {
	if (!(el instanceof HTMLElement) || el === S.artboard || NON_LAYER_TAGS.has(el.tagName)) return false;
	const p = el.parentElement;
	return p === S.artboard || (S.isGroup(p) && S.isLayer(p));
};

S.layerChildren = (container) =>
	[...container.children].filter((c): c is Layer => c instanceof HTMLElement && !NON_LAYER_TAGS.has(c.tagName));

S.allLayers = (root = S.artboard) => {
	const out: Layer[] = [];
	const walk = (c: Element) => {
		for (const el of S.layerChildren(c)) {
			out.push(el);
			if (S.isGroup(el)) walk(el);
		}
	};
	walk(root);
	return out;
};

S.typeOf = (el) => el.dataset.type || (el.tagName === "IMG" ? "image" : "html");
S.nameOf = (el) => el.dataset.name || S.TYPE_LABELS[S.typeOf(el)] || el.tagName.toLowerCase();

S.isLocked = (el) => {
	for (let n: HTMLElement | null = el; n && n !== S.artboard; n = n.parentElement) if (n.hasAttribute("data-locked")) return true;
	return false;
};
S.isHidden = (el) => {
	for (let n: HTMLElement | null = el; n && n !== S.artboard; n = n.parentElement) if (n.hidden) return true;
	return false;
};

// Layers containing `target`, deepest first. Empty when target is outside the artboard.
S.layerChain = (target) => {
	const chain: Layer[] = [];
	if (!target || target === S.artboard || !S.artboard.contains(target)) return chain;
	for (let n: Element | null = target; n && n !== S.artboard; n = n.parentElement) if (S.isLayer(n)) chain.push(n);
	return chain;
};

S.sortByDom = (els) => [...els].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

// Drops layers whose ancestor is also in the list (operating on both would apply changes twice).
S.topmostOnly = (els) => els.filter((el) => !els.some((o) => o !== el && o.contains(el)));

// ---------- Geometry ----------
S.parseTransform = (t = "") => {
	const r = /rotate\(\s*(-?[\d.]+(?:e-?\d+)?)deg\s*\)/.exec(t);
	const s = /scale\(\s*(-?[\d.]+)(?:\s*,\s*(-?[\d.]+))?\s*\)/.exec(t);
	return { rot: r ? +r[1] : 0, sx: s ? +s[1] : 1, sy: s ? +(s[2] ?? s[1]) : 1 };
};

const num = (v: string, fallback: number) => {
	const n = parseFloat(v);
	return Number.isFinite(n) ? n : fallback;
};

// Position is relative to the parent (artboard or group); size is the border-box size.
S.getGeom = (el) => {
	const cs = getComputedStyle(el);
	const { rot, sx, sy } = S.parseTransform(el.style.transform);
	return {
		x: num(cs.left, el.offsetLeft),
		y: num(cs.top, el.offsetTop),
		w: num(cs.width, el.offsetWidth),
		h: num(cs.height, el.offsetHeight),
		rot,
		sx,
		sy,
	};
};

const normRot = (r: number) => {
	let a = ((r % 360) + 360) % 360;
	if (a > 180) a -= 360;
	return S.round(a, 2);
};

S.isTextAuto = (el) => S.typeOf(el) === "text" && !el.style.width;

// Text layers never get a fixed height, and only get a width once they are in fixed-width mode.
S.setGeom = (el, g) => {
	const type = S.typeOf(el);
	if (g.x != null) el.style.left = S.px(g.x);
	if (g.y != null) el.style.top = S.px(g.y);
	if (g.w != null && !(type === "text" && !el.style.width)) el.style.width = S.px(Math.max(1, g.w));
	if (g.h != null && type !== "text") el.style.height = S.px(Math.max(type === "line" ? 0.5 : 1, g.h));
	if (g.rot != null || g.sx != null || g.sy != null) {
		const cur = S.parseTransform(el.style.transform);
		const rot = normRot(g.rot ?? cur.rot);
		const sx = g.sx ?? cur.sx;
		const sy = g.sy ?? cur.sy;
		const parts: string[] = [];
		if (rot !== 0) parts.push(`rotate(${rot}deg)`);
		if (sx !== 1 || sy !== 1) parts.push(`scale(${sx}, ${sy})`);
		el.style.transform = parts.join(" ");
	}
};

S.setTextWidth = (el, w) => {
	if (w == null) {
		el.style.removeProperty("width");
		el.style.whiteSpace = "pre";
	} else {
		el.style.width = S.px(Math.max(1, w));
		el.style.whiteSpace = "pre-wrap";
	}
};

// Local box -> parent coordinates (transform-origin is the box center).
S.localMatrix = (el, g = S.getGeom(el), withFlip = true) => {
	let m = new DOMMatrix().translate(g.x + g.w / 2, g.y + g.h / 2).rotate(g.rot);
	if (withFlip) m = m.scale(g.sx, g.sy);
	return m.translate(-g.w / 2, -g.h / 2);
};

// Parent coordinates -> artboard coordinates.
S.parentMatrix = (el) => {
	const chain: HTMLElement[] = [];
	for (let p = el.parentElement; p && p !== S.artboard; p = p.parentElement) chain.unshift(p);
	let m = new DOMMatrix();
	for (const p of chain) m = m.multiply(S.localMatrix(p));
	return m;
};

S.worldMatrix = (el) => S.parentMatrix(el).multiply(S.localMatrix(el));

const corners = (g: Geom): [number, number][] => [
	[0, 0],
	[g.w, 0],
	[g.w, g.h],
	[0, g.h],
];

// The 4 corners (tl, tr, br, bl) of a layer in artboard coordinates.
S.quad = (el, withFlip = true) => {
	const g = S.getGeom(el);
	const m = S.parentMatrix(el).multiply(S.localMatrix(el, g, withFlip));
	return corners(g).map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
};

S.quadInParent = (el) => {
	const g = S.getGeom(el);
	const m = S.localMatrix(el, g);
	return corners(g).map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
};

// Bounds of a non-empty point set.
const boundsOf = (pts: Point[]): Bounds => {
	const xs = pts.map((p) => p.x);
	const ys = pts.map((p) => p.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	const r = Math.max(...xs);
	const b = Math.max(...ys);
	return { x, y, r, b, w: r - x, h: b - y, cx: (x + r) / 2, cy: (y + b) / 2 };
};

S.bounds = (pts) => {
	if (!pts.length) return null;
	return boundsOf(pts);
};

S.layerBounds = (el) => boundsOf(S.quad(el));
S.selectionBounds = (els) => S.bounds(els.filter((e) => !S.isHidden(e)).flatMap((e) => S.quad(e)));

S.worldCenter = (el) => {
	const g = S.getGeom(el);
	return S.worldMatrix(el).transformPoint(new DOMPoint(g.w / 2, g.h / 2));
};

// Converts an artboard-space delta into the layer's parent space.
S.toParentDelta = (el, dx, dy) => {
	const inv = S.parentMatrix(el).inverse();
	const a = inv.transformPoint(new DOMPoint(0, 0));
	const b = inv.transformPoint(new DOMPoint(dx, dy));
	return [b.x - a.x, b.y - a.y];
};

S.moveBy = (el, dx, dy) => {
	const [lx, ly] = S.toParentDelta(el, dx, dy);
	const g = S.getGeom(el);
	S.setGeom(el, { x: g.x + lx, y: g.y + ly });
};

// Moves a layer so its center lands on an artboard-space point.
S.placeCenter = (el, c) => {
	const g = S.getGeom(el);
	const p = S.parentMatrix(el).inverse().transformPoint(new DOMPoint(c.x, c.y));
	S.setGeom(el, { x: p.x - g.w / 2, y: p.y - g.h / 2 });
};

S.artboardSize = () => ({ w: S.artboard.offsetWidth, h: S.artboard.offsetHeight });

S.containerBounds = (container) => {
	if (container === S.artboard) {
		const { w, h } = S.artboardSize();
		return boundsOf([new DOMPoint(0, 0), new DOMPoint(w, h)]);
	}
	return S.layerBounds(container);
};

// ---------- Vector shapes ----------
const SWOOSH =
	"M24 7.8L6.442 15.276c-1.456.616-2.679.925-3.668.925-1.12 0-1.933-.392-2.437-1.177-.317-.504-.41-1.143-.28-1.918.13-.775.476-1.6 1.036-2.478.467-.71 1.232-1.643 2.297-2.8a6.122 6.122 0 0 0-.784 1.848c-.28 1.195-.028 2.072.756 2.632.373.261.886.392 1.54.392.522 0 1.11-.084 1.764-.252L24 7.8z";

S.SHAPES = {
	star: {
		label: "Star",
		viewBox: "0 0 100 100",
		body: '<polygon points="50,4 61.8,38.2 97.6,38.2 68.9,59.5 79.4,93.6 50,72.4 20.6,93.6 31.1,59.5 2.4,38.2 38.2,38.2"/>',
	},
	triangle: { label: "Triangle", viewBox: "0 0 100 100", body: '<polygon points="50,6 96,94 4,94"/>' },
	hexagon: { label: "Hexagon", viewBox: "0 0 100 100", body: '<polygon points="25,6 75,6 98,50 75,94 25,94 2,50"/>' },
	heart: {
		label: "Heart",
		viewBox: "0 0 100 100",
		body: '<path d="M50 92C22 72 2 54 2 32A24 24 0 0 1 50 20A24 24 0 0 1 98 32C98 54 78 72 50 92Z"/>',
	},
	arrow: { label: "Arrow", viewBox: "0 0 100 100", body: '<polygon points="2,36 60,36 60,12 98,50 60,88 60,64 2,64"/>' },
	swoosh: { label: "Swoosh", viewBox: "0 6.5 24 10.5", body: `<path d="${SWOOSH}"/>` },
};

S.vectorSvg = (key) => {
	const s = S.SHAPES[key];
	const body = s.body.replace(/<(path|polygon)\b/g, '<$1 vector-effect="non-scaling-stroke"');
	return `<svg viewBox="${s.viewBox}" preserveAspectRatio="none" width="100%" height="100%" fill="currentColor" style="display: block; overflow: visible;">${body}</svg>`;
};

S.shapeAspect = (key) => {
	const [, , w, h] = S.SHAPES[key].viewBox.split(/\s+/).map(Number);
	return w / h;
};

S.SAMPLE_HTML =
	'<button style="all: unset; box-sizing: border-box; display: grid; place-items: center; width: 100%; height: 100%; ' +
	'border-radius: 999px; background: #111111; color: #ffffff; font: 600 22px/1 Inter, sans-serif; cursor: pointer;">Shop now</button>';

// ---------- Creating layers ----------
S.nextName = (type, base = S.TYPE_LABELS[type]) => {
	const names = new Set(S.allLayers().map(S.nameOf));
	let n = 1;
	while (names.has(`${base} ${n}`)) n++;
	return `${base} ${n}`;
};

S.createLayer = (type, o = {}) => {
	const el = document.createElement(type === "image" ? "img" : "div");
	el.id = S.uid();
	el.dataset.type = type;
	el.dataset.name = o.name || S.nextName(type, o.shape ? S.SHAPES[o.shape].label : undefined);
	const x = S.round(o.x ?? 0);
	const y = S.round(o.y ?? 0);
	const w = S.round(o.w ?? 100);
	const h = S.round(o.h ?? 100);
	const box = `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px;`;
	switch (type) {
		case "rect":
			el.style.cssText = `${box} background-color: ${o.fill ?? "#d9d9d9"};`;
			break;
		case "ellipse":
			el.style.cssText = `${box} border-radius: 50%; background-color: ${o.fill ?? "#d9d9d9"};`;
			break;
		case "line":
			el.style.cssText = `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${S.round(o.h ?? 2)}px; background-color: ${o.fill ?? "#111111"};`;
			break;
		case "text":
			el.style.cssText =
				`position: absolute; left: ${x}px; top: ${y}px;` +
				(o.w ? ` width: ${w}px; white-space: pre-wrap;` : " white-space: pre;") +
				` font-family: 'Inter', sans-serif; font-size: ${o.size ?? 48}px; font-weight: 400; line-height: 1.2; color: #111111;`;
			el.textContent = o.text ?? "Text";
			break;
		case "image":
			if (el instanceof HTMLImageElement) {
				el.src = String(o.src);
				el.alt = o.alt || "";
			}
			el.style.cssText = `${box} object-fit: cover;`;
			break;
		case "vector":
			el.style.cssText = `${box} color: ${o.fill ?? "#111111"};`;
			el.innerHTML = S.vectorSvg(o.shape || "star");
			break;
		case "html":
			el.style.cssText = box;
			el.innerHTML = o.html ?? "";
			break;
		case "group":
			el.style.cssText = box;
			break;
	}
	if (o.rot) S.setGeom(el, { rot: o.rot });
	return el;
};

S.cloneLayer = (el) => {
	const c = S.cleanClone(el);
	for (const n of [c, ...c.querySelectorAll("[data-type]")]) n.id = S.uid();
	return c;
};

// ---------- Layer operations ----------
S.duplicateLayers = (els, offset = 10) => {
	const clones: Layer[] = [];
	for (const el of S.sortByDom(S.topmostOnly(els))) {
		const c = S.cloneLayer(el);
		el.after(c);
		if (offset) S.moveBy(c, offset, offset);
		clones.push(c);
	}
	return clones;
};

S.deleteLayers = (els) => {
	for (const el of els) el.remove();
};

S.groupLayers = (els) => {
	els = S.sortByDom(S.topmostOnly(els));
	if (!els.length) return null;
	const parent = els[0].parentElement;
	if (!els.every((e) => e.parentElement === parent)) {
		S.toast("Layers must share the same parent to be grouped.", "warn");
		return null;
	}
	const b = boundsOf(els.flatMap(S.quadInParent));
	const group = S.createLayer("group", { x: b.x, y: b.y, w: b.w, h: b.h });
	els[els.length - 1].after(group);
	for (const el of els) {
		const g = S.getGeom(el);
		group.append(el);
		S.setGeom(el, { x: g.x - b.x, y: g.y - b.y });
	}
	return group;
};

S.ungroupLayers = (groups) => {
	const out: Layer[] = [];
	for (const group of groups) {
		if (!S.isGroup(group)) continue;
		const gm = S.localMatrix(group);
		const gg = S.getGeom(group);
		const groupOpacity = parseFloat(group.style.opacity);
		for (const kid of S.layerChildren(group)) {
			const kg = S.getGeom(kid);
			const c = gm.transformPoint(new DOMPoint(kg.x + kg.w / 2, kg.y + kg.h / 2));
			group.before(kid);
			S.setGeom(kid, { x: c.x - kg.w / 2, y: c.y - kg.h / 2, rot: kg.rot + gg.rot });
			if (Number.isFinite(groupOpacity) && groupOpacity < 1) {
				const own = parseFloat(kid.style.opacity);
				kid.style.opacity = String(S.round((Number.isFinite(own) ? own : 1) * groupOpacity, 3));
			}
			out.push(kid);
		}
		group.remove();
	}
	return out;
};

S.arrange = (els, mode) => {
	els = S.sortByDom(els);
	const next = (e: Layer) => e.nextElementSibling;
	const prev = (e: Layer) => e.previousElementSibling;
	if (mode === "front") for (const e of els) e.parentElement?.append(e);
	if (mode === "back") for (const e of [...els].reverse()) e.parentElement?.prepend(e);
	if (mode === "forward") {
		[...els].reverse().forEach((e) => {
			const n = next(e);
			if (n && !els.some((x) => x === n)) n.after(e);
		});
	}
	if (mode === "backward") {
		els.forEach((e) => {
			const p = prev(e);
			if (p && !els.some((x) => x === p)) p.before(e);
		});
	}
};

// Single layer: aligns to its parent (artboard or group). Several: aligns to the selection bounds.
S.alignLayers = (els, mode) => {
	if (!els.length) return;
	const parent = els[0].parentElement;
	const target = els.length === 1 ? parent && S.containerBounds(parent) : S.selectionBounds(els);
	if (!target) return; // detached layer, or every selected layer is hidden
	for (const el of els) {
		const b = S.layerBounds(el);
		let dx = 0;
		let dy = 0;
		if (mode === "left") dx = target.x - b.x;
		if (mode === "hcenter") dx = target.cx - b.cx;
		if (mode === "right") dx = target.r - b.r;
		if (mode === "top") dy = target.y - b.y;
		if (mode === "vmiddle") dy = target.cy - b.cy;
		if (mode === "bottom") dy = target.b - b.b;
		S.moveBy(el, dx, dy);
	}
};

S.distributeLayers = (els, axis) => {
	if (els.length < 3) return;
	const items = els.map((e) => ({ e, b: S.layerBounds(e) })).sort((a, b) => (axis === "h" ? a.b.x - b.b.x : a.b.y - b.b.y));
	const size = (b: Bounds) => (axis === "h" ? b.w : b.h);
	const last = items[items.length - 1];
	const start = axis === "h" ? items[0].b.x : items[0].b.y;
	const end = axis === "h" ? last.b.r : last.b.b;
	const gap = (end - start - items.reduce((s, i) => s + size(i.b), 0)) / (items.length - 1);
	let cursor = start;
	for (const { e, b } of items) {
		const pos = axis === "h" ? b.x : b.y;
		if (axis === "h") S.moveBy(e, cursor - pos, 0);
		else S.moveBy(e, 0, cursor - pos);
		cursor += size(b) + gap;
	}
};

S.flipLayers = (els, axis) => {
	for (const el of els) {
		const g = S.getGeom(el);
		S.setGeom(el, axis === "h" ? { sx: -g.sx } : { sy: -g.sy });
	}
};

// Scales what's inside a layer when it is resized: group children and (for uniform scaling) font sizes.
S.scaleContents = (el, sx, sy) => {
	if (!Number.isFinite(sx) || !Number.isFinite(sy) || (sx === 1 && sy === 1)) return;
	const type = S.typeOf(el);
	if (type === "text" && Math.abs(sx - sy) < 1e-3) {
		el.style.fontSize = S.px(parseFloat(getComputedStyle(el).fontSize) * sy);
	}
	if (type === "group") {
		for (const kid of S.layerChildren(el)) {
			const g = S.getGeom(kid);
			S.scaleContents(kid, sx, sy);
			S.setGeom(kid, { x: g.x * sx, y: g.y * sy, w: g.w * sx, h: g.h * sy });
		}
	}
};

// Scaling several layers about an artboard-space anchor. Capture once, then apply any number of times.
S.captureStarts = (els) =>
	S.topmostOnly(els).map((el) => ({
		el,
		g: S.getGeom(el),
		c: S.worldCenter(el),
		fs: parseFloat(getComputedStyle(el).fontSize),
	}));

S.applyScale = (starts, anchor, sx, sy) => {
	const uniform = Math.abs(sx - sy) < 1e-3;
	for (const s of starts) {
		const { el } = s;
		const type = S.typeOf(el);
		const cur = S.getGeom(el);
		const w = s.g.w * sx;
		const h = s.g.h * sy;
		if (type === "group") S.scaleContents(el, w / cur.w, h / cur.h);
		if (type === "text" && uniform) el.style.fontSize = S.px(s.fs * sy);
		S.setGeom(el, { w, h });
		S.placeCenter(el, { x: anchor.x + (s.c.x - anchor.x) * sx, y: anchor.y + (s.c.y - anchor.y) * sy });
	}
};

// Layers positioned with translate(), margins or right/bottom are rewritten to plain left/top in the same
// visual place (hand-written and agent-written HTML often centers this way), so geometry stays exact.
const HAS_TRANSLATE = /\btranslate(?:3d|X|Y|Z)?\(/i;
const TRANSLATES = /\btranslate(?:3d|X|Y|Z)?\([^)]*\)/gi;
S.normalizeLayerBoxes = () => {
	const ab = S.artboard.getBoundingClientRect();
	const z = S.view.zoom;
	for (const el of S.allLayers()) {
		if (S.isHidden(el)) continue; // nothing to measure
		const st = el.style;
		const cs = getComputedStyle(el);
		if (cs.position !== "absolute") continue;
		const translated = HAS_TRANSLATE.test(st.transform);
		const margined = parseFloat(cs.marginLeft) !== 0 || parseFloat(cs.marginTop) !== 0;
		const farAnchored = (!st.left && !!st.right) || (!st.top && !!st.bottom);
		if (!translated && !margined && !farAnchored) continue;
		const r = el.getBoundingClientRect();
		const center = { x: (r.left + r.width / 2 - ab.left) / z, y: (r.top + r.height / 2 - ab.top) / z };
		const { width, height } = cs;
		if (translated) st.transform = st.transform.replace(TRANSLATES, "").trim();
		if (margined) st.margin = "0";
		if (farAnchored) {
			st.removeProperty("right");
			st.removeProperty("bottom");
			if (S.typeOf(el) !== "text") [st.width, st.height] = [width, height];
		}
		S.placeCenter(el, center);
	}
};

// Keeps group boxes fitted to their children and removes empty groups (rotated/flipped groups are left alone).
S.normalizeGroups = () => {
	const groups = S.$$('[data-type="group"]', S.artboard)
		.filter((g) => S.isLayer(g))
		.reverse();
	for (const group of groups) {
		const kids = S.layerChildren(group);
		if (!kids.length) {
			group.remove();
			continue;
		}
		const gg = S.getGeom(group);
		if (gg.rot !== 0 || gg.sx !== 1 || gg.sy !== 1) continue;
		const visible = kids.filter((k) => !k.hidden);
		if (!visible.length) continue;
		const b = boundsOf(visible.flatMap(S.quadInParent));
		const near = (a: number, c: number) => Math.abs(a - c) < 0.01;
		if (near(b.x, 0) && near(b.y, 0) && near(b.w, gg.w) && near(b.h, gg.h)) continue;
		for (const kid of kids) {
			const kg = S.getGeom(kid);
			S.setGeom(kid, { x: kg.x - b.x, y: kg.y - b.y });
		}
		S.setGeom(group, { x: gg.x + b.x, y: gg.y + b.y, w: b.w, h: b.h });
	}
};

// Re-parents layers while keeping them in the same place on the artboard.
// position: "above" | "below" (z-order relative to target) | "inside" (top of target group).
S.moveLayersTo = (els, target, position) => {
	els = S.sortByDom(S.topmostOnly(els)).filter((e) => e !== target && !e.contains(target));
	if (!els.length) return;
	const centers = els.map((e) => S.worldCenter(e));
	if (position === "inside") {
		for (const e of els) target.append(e);
	} else if (position === "above") {
		let anchor = target;
		for (const e of els) {
			anchor.after(e);
			anchor = e;
		}
	} else {
		for (const e of els) target.before(e);
	}
	els.forEach((e, i) => {
		S.placeCenter(e, centers[i]);
	});
};

// Snapping candidates (artboard edges/center plus other layers' edges/centers).
S.snapTargets = (exclude) => {
	const { w, h } = S.artboardSize();
	const xs = [0, w / 2, w];
	const ys = [0, h / 2, h];
	const skip = (el: Layer) => exclude.some((ex) => ex === el || ex.contains(el) || el.contains(ex));
	for (const el of S.allLayers()) {
		if (skip(el) || S.isHidden(el)) continue;
		const b = S.layerBounds(el);
		xs.push(b.x, b.cx, b.r);
		ys.push(b.y, b.cy, b.b);
	}
	return { xs, ys };
};
