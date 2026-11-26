/* Design Studio: the canvas. Zoom/pan, selection overlay with handles, and every pointer interaction
   (select, marquee, move with snapping, resize, rotate, draw, text editing, image drop). */
import { type Layer, S } from "../engine/core";
import type { Bounds, Geom, Point, ScaleStart } from "../engine/model";

type Rect = { x: number; y: number; w: number; h: number };
/** Snapping candidates from `S.snapTargets`. */
type SnapTargets = { xs: number[]; ys: number[] };

declare module "../engine/core" {
	interface Studio {
		/** Last pointer position, in artboard coordinates (shown in the status bar). */
		pointer: Point;
		setTool(tool: string): void;
		/** Applies `S.view` (zoom/pan) to the world transform. */
		applyView(): void;
		clientToArtboard(clientX: number, clientY: number): Point;
		/** Zooms keeping the given client point in place (default: the viewport center). */
		zoomAt(zoom: number, clientX?: number, clientY?: number): void;
		zoomBy(factor: number): void;
		/** Fits an artboard-space rectangle in the viewport with `pad` screen pixels around it. */
		zoomToRect(b: Rect, pad?: number): void;
		zoomToFit(): void;
		zoomToSelection(): void;
		/** Makes a text layer editable in place (selecting all its text, or placing the caret at the end). */
		startTextEdit(el: Layer, selectAll?: boolean): void;
		finishTextEdit(): void;
		initCanvas(): void;
	}
}

// ---------- Pointer interaction state ----------
interface PanAction {
	type: "pan";
	sx: number;
	sy: number;
	px: number;
	py: number;
}

interface MoveAction {
	type: "move";
	p0: Point;
	sx: number;
	sy: number;
	els: Layer[];
	/** Shift-click on a selected layer deselects it, unless the click turns into a drag. */
	toggleOff: Layer | null;
	alt: boolean;
	moved: boolean;
	// Captured when the drag starts.
	starts: { el: Layer; g: Geom }[];
	bounds: Bounds | null;
	targets: SnapTargets | null;
}

interface ResizeAction {
	type: "resize";
	el: Layer;
	hx: number;
	hy: number;
	g: Geom;
	pmInv: DOMMatrix;
	fs: number;
	layerType: string;
	textAuto: boolean;
	moved: boolean;
}

interface ScaleAction {
	type: "scale";
	hx: number;
	hy: number;
	b: Bounds;
	starts: ScaleStart[];
	moved: boolean;
}

interface RotateAction {
	type: "rotate";
	center: Point;
	a0: number;
	starts: { el: Layer; g: Geom; c: Point }[];
	moved: boolean;
	/** Current rotation in degrees (shown in the size label). */
	delta?: number;
}

interface DrawAction {
	type: "draw";
	tool: string;
	p0: Point;
	el: Layer | null;
	/** Text box being dragged out by the text tool. */
	rect?: Rect;
	moved: boolean;
}

interface MarqueeAction {
	type: "marquee";
	p0: Point;
	base: Layer[];
	/** Ids of the last applied selection, to skip redundant updates. */
	last: string;
}

type Action = PanAction | MoveAction | ResizeAction | ScaleAction | RotateAction | DrawAction | MarqueeAction;

let vp: HTMLElement;
let world: HTMLElement;
let overlay: SVGSVGElement;
let action: Action | null = null;
let guides: { x: number[]; y: number[] } = { x: [], y: [] };
let marquee: Rect | null = null;
let spaceDown = false;
S.pointer = { x: 0, y: 0 };

const HANDLES = {
	nw: [-1, -1],
	n: [0, -1],
	ne: [1, -1],
	e: [1, 0],
	se: [1, 1],
	s: [0, 1],
	sw: [-1, 1],
	w: [-1, 0],
} satisfies Record<string, [number, number]>;

const isHandleName = (name: string): name is keyof typeof HANDLES => Object.hasOwn(HANDLES, name);

// ---------- Tools ----------
S.setTool = (tool) => {
	S.finishTextEdit();
	S.tool = tool;
	vp.dataset.tool = tool === "select" || tool === "hand" ? tool : "draw";
	S.emit("tool");
};

// ---------- View (zoom / pan) ----------
S.applyView = () => {
	const { zoom, panX, panY } = S.view;
	world.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
	S.invalidate(["overlay", "status"]);
};

S.clientToArtboard = (clientX, clientY) => {
	const r = vp.getBoundingClientRect();
	return { x: (clientX - r.left - S.view.panX) / S.view.zoom, y: (clientY - r.top - S.view.panY) / S.view.zoom };
};

const toScreen = (p: Point): Point => ({ x: S.view.panX + p.x * S.view.zoom, y: S.view.panY + p.y * S.view.zoom });

S.zoomAt = (zoom, clientX, clientY) => {
	const r = vp.getBoundingClientRect();
	const cx = clientX ?? r.left + r.width / 2;
	const cy = clientY ?? r.top + r.height / 2;
	const a = S.clientToArtboard(cx, cy);
	const z = S.clamp(zoom, 0.02, 64);
	S.view.zoom = z;
	S.view.panX = cx - r.left - a.x * z;
	S.view.panY = cy - r.top - a.y * z;
	S.applyView();
};

S.zoomBy = (factor) => S.zoomAt(S.view.zoom * factor);

S.zoomToRect = (b, pad = 60) => {
	const r = vp.getBoundingClientRect();
	if (!r.width || !r.height || !b.w || !b.h) return;
	const z = S.clamp(Math.min((r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h), 0.02, 64);
	S.view.zoom = z;
	S.view.panX = (r.width - b.w * z) / 2 - b.x * z;
	S.view.panY = (r.height - b.h * z) / 2 - b.y * z;
	S.applyView();
};

S.zoomToFit = () => {
	const { w, h } = S.artboardSize();
	S.zoomToRect({ x: 0, y: 0, w, h });
};

S.zoomToSelection = () => {
	const b = S.selectionBounds(S.getSelection());
	if (b && b.w > 0 && b.h > 0) S.zoomToRect(b, 80);
	else S.zoomToFit();
};

// ---------- Overlay ----------
const pts = (list: Point[]) => list.map((p) => `${S.round(p.x, 1)},${S.round(p.y, 1)}`).join(" ");
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

// Point on a quad [tl, tr, br, bl] for handle direction (hx, hy) in -1..1.
const handlePoint = (q: Point[], hx: number, hy: number) => {
	const u = (hx + 1) / 2;
	const v = (hy + 1) / 2;
	return lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v);
};

const RESIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
const cursorFor = (center: Point, p: Point) => {
	const a = ((Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI + 360 + 22.5) % 180;
	return RESIZE_CURSORS[Math.floor(a / 45) % 4];
};

function selectionFrame(sel: Layer[]): { corners: Point[]; el: Layer | null } | null {
	if (sel.length === 1) return { corners: S.quad(sel[0], false), el: sel[0] };
	const b = S.selectionBounds(sel);
	if (!b) return null;
	return {
		corners: [
			{ x: b.x, y: b.y },
			{ x: b.r, y: b.y },
			{ x: b.r, y: b.b },
			{ x: b.x, y: b.b },
		],
		el: null,
	};
}

function renderOverlay() {
	const W = vp.clientWidth;
	const H = vp.clientHeight;
	overlay.setAttribute("width", String(W));
	overlay.setAttribute("height", String(H));
	const z = S.view.zoom;
	const { w: aw, h: ah } = S.artboardSize();
	const tl = toScreen({ x: 0, y: 0 });
	const out: string[] = [];

	if (S.settings.showGrid && S.settings.gridSize * z >= 4) {
		const g = S.settings.gridSize * z;
		out.push(
			`<defs><pattern id="ov-grid" width="${g}" height="${g}" patternUnits="userSpaceOnUse" x="${tl.x}" y="${tl.y}">` +
				`<path d="M ${g} 0 L 0 0 0 ${g}" class="grid-line"/></pattern></defs>` +
				`<rect x="${tl.x}" y="${tl.y}" width="${aw * z}" height="${ah * z}" fill="url(#ov-grid)"/>`,
		);
	}

	out.push(
		`<text class="ab-label" x="${tl.x}" y="${tl.y - 8}">${S.escapeHtml(S.artboard.dataset.name || "Artboard")}` +
			`<tspan class="ab-size" dx="8">${Math.round(aw)} × ${Math.round(ah)}</tspan></text>`,
	);

	const sel = S.getSelection();
	const hv = S.hover;
	const dragging = action !== null && "moved" in action && action.moved;
	if (hv?.isConnected && S.artboard.contains(hv) && !sel.includes(hv) && !S.isHidden(hv) && !dragging) {
		out.push(`<polygon class="hover" points="${pts(S.quad(hv).map(toScreen))}"/>`);
	}
	for (const el of sel) {
		if (!S.isHidden(el)) out.push(`<polygon class="sel-outline" points="${pts(S.quad(el).map(toScreen))}"/>`);
	}

	const editable = sel.filter((e) => !S.isHidden(e) && !S.isLocked(e));
	const frame = editable.length && !S.editingText && !(action && action.type === "move" && action.moved) ? selectionFrame(editable) : null;
	if (frame) {
		const sc = frame.corners.map(toScreen);
		if (!frame.el) out.push(`<polygon class="sel-box" points="${pts(sc)}"/>`);
		const type = frame.el ? S.typeOf(frame.el) : null;
		const wpx = Math.hypot(sc[1].x - sc[0].x, sc[1].y - sc[0].y);
		const hpx = Math.hypot(sc[3].x - sc[0].x, sc[3].y - sc[0].y);
		const angle = (Math.atan2(sc[1].y - sc[0].y, sc[1].x - sc[0].x) * 180) / Math.PI;
		const center = handlePoint(sc, 0, 0);

		// Rotation handle sits above the top edge, along the frame's "up" direction.
		const rad = (angle * Math.PI) / 180;
		const top = handlePoint(sc, 0, -1);
		const rot = { x: top.x + Math.sin(rad) * 22, y: top.y - Math.cos(rad) * 22 };
		out.push(`<line class="rot-stem" x1="${top.x}" y1="${top.y}" x2="${rot.x}" y2="${rot.y}"/>`);
		out.push(
			`<circle data-handle="rotate" class="rot-handle" cx="${rot.x}" cy="${rot.y}" r="5"><title>Rotate (Shift = 15° steps)</title></circle>`,
		);

		for (const [name, [hx, hy]] of Object.entries(HANDLES)) {
			if (type === "text" && hx === 0) continue; // text height follows its content
			if (type === "line" && hy !== 0) continue;
			if (hx === 0 && wpx < 28) continue;
			if (hy === 0 && hpx < 28) continue;
			const p = handlePoint(sc, hx, hy);
			out.push(
				`<rect data-handle="${name}" class="handle" x="${p.x - 4}" y="${p.y - 4}" width="8" height="8" ` +
					`transform="rotate(${S.round(angle, 2)} ${p.x} ${p.y})" style="cursor:${cursorFor(center, p)}"/>`,
			);
		}

		let label: string;
		if (action && action.type === "rotate" && action.moved) label = `${S.round(action.delta ?? 0, 1)}°`;
		else if (frame.el) {
			const g = S.getGeom(frame.el);
			label = `${S.round(g.w, 1)} × ${S.round(g.h, 1)}`;
		} else {
			const b = S.selectionBounds(editable);
			label = b ? `${S.round(b.w, 1)} × ${S.round(b.h, 1)}` : "";
		}
		const sb = S.bounds(sc);
		const tw = label.length * 6.6 + 12;
		if (sb) {
			out.push(
				`<g class="size-label" transform="translate(${sb.cx} ${sb.b + 14})"><rect x="${-tw / 2}" y="-9" width="${tw}" height="18" rx="3"/>` +
					`<text x="0" y="4" text-anchor="middle">${label}</text></g>`,
			);
		}
	}

	for (const gx of guides.x) {
		const s = toScreen({ x: gx, y: 0 });
		out.push(`<line class="guide" x1="${s.x}" y1="0" x2="${s.x}" y2="${H}"/>`);
	}
	for (const gy of guides.y) {
		const s = toScreen({ x: 0, y: gy });
		out.push(`<line class="guide" x1="0" y1="${s.y}" x2="${W}" y2="${s.y}"/>`);
	}
	if (marquee) {
		const a = toScreen(marquee);
		out.push(`<rect class="marquee" x="${a.x}" y="${a.y}" width="${marquee.w * z}" height="${marquee.h * z}"/>`);
	}
	if (action && action.type === "draw" && action.tool === "text" && action.rect) {
		const a = toScreen(action.rect);
		out.push(`<rect class="marquee" x="${a.x}" y="${a.y}" width="${action.rect.w * z}" height="${action.rect.h * z}"/>`);
	}

	overlay.innerHTML = out.join("");
}

function renderStatus() {
	const sel = S.getSelection();
	const p = S.pointer;
	let info = "No selection";
	if (sel.length === 1) info = `${S.nameOf(sel[0])} (${S.TYPE_LABELS[S.typeOf(sel[0])] || "Layer"})`;
	else if (sel.length > 1) info = `${sel.length} layers selected`;
	const save = S.saveState === "failed" ? "Autosave failed (storage full?): use File › Save project" : "All changes saved";
	S.$("#statusbar").textContent = `X ${Math.round(p.x)}   Y ${Math.round(p.y)}   ·   ${info}   ·   ${save}`;
	S.$("#zoomLabel").textContent = `${Math.round(S.view.zoom * 100)}%`;
}

// ---------- Hit testing ----------
const targetElement = (e: Event) => (e.target instanceof Element ? e.target : null);

// Picks the layer to select for a click: top-level by default, deeper once you are "inside" a group
// (a sibling or child of the current selection), or the deepest layer with Ctrl/Cmd.
function pick(chain: Layer[], deep: boolean): Layer | null {
	if (!chain.length || S.isLocked(chain[0])) return null;
	if (deep) return chain[0];
	const context = new Set<HTMLElement>();
	for (const s of S.getSelection()) for (let p = s.parentElement; p && p !== S.artboard; p = p.parentElement) context.add(p);
	let i = chain.length - 1;
	while (i > 0 && context.has(chain[i])) i--;
	return chain[i];
}

// ---------- Snapping ----------
function closest(edges: number[], cands: number[], threshold: number) {
	let best: { diff: number; at: number } | null = null;
	for (const e of edges) {
		for (const c of cands) {
			const d = c - e;
			if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.diff))) best = { diff: d, at: c };
		}
	}
	return best;
}

function snapDelta(b: Bounds | null, dx: number, dy: number, targets: SnapTargets | null) {
	const res: { dx: number; dy: number; gx: number[]; gy: number[] } = { dx, dy, gx: [], gy: [] };
	if (!b) return res;
	if (targets) {
		const th = 6 / S.view.zoom;
		const sx = closest([b.x + dx, b.cx + dx, b.r + dx], targets.xs, th);
		const sy = closest([b.y + dy, b.cy + dy, b.b + dy], targets.ys, th);
		if (sx) [res.dx, res.gx] = [dx + sx.diff, [sx.at]];
		if (sy) [res.dy, res.gy] = [dy + sy.diff, [sy.at]];
	}
	if (S.settings.snapGrid) {
		const gs = S.settings.gridSize;
		if (!res.gx.length) res.dx = Math.round((b.x + dx) / gs) * gs - b.x;
		if (!res.gy.length) res.dy = Math.round((b.y + dy) / gs) * gs - b.y;
	}
	return res;
}

// ---------- Pointer interactions ----------
function onPointerDown(e: PointerEvent) {
	if (e.button === 2) return;
	const target = targetElement(e);
	if (S.editingText) {
		if (target && S.editingText.contains(target)) return;
		S.finishTextEdit();
	}
	const active = document.activeElement;
	if ((active instanceof HTMLElement || active instanceof SVGElement) && active !== document.body && !vp.contains(active)) active.blur();
	vp.focus({ preventScroll: true });
	e.preventDefault();

	const p = S.clientToArtboard(e.clientX, e.clientY);
	if (e.button === 1 || spaceDown || S.tool === "hand") {
		action = { type: "pan", sx: e.clientX, sy: e.clientY, px: S.view.panX, py: S.view.panY };
		vp.classList.add("panning");
		return;
	}
	const handle = target?.closest("[data-handle]");
	if (handle) {
		startTransform(handle.getAttribute("data-handle") ?? "", p);
		return;
	}
	if (S.tool !== "select") {
		action = { type: "draw", tool: S.tool, p0: p, el: null, moved: false };
		return;
	}

	const hit = pick(S.layerChain(target), e.ctrlKey || e.metaKey);
	if (!hit) {
		const base = e.shiftKey ? S.getSelection() : [];
		if (!e.shiftKey) S.setSelection([]);
		action = { type: "marquee", p0: p, base, last: "" };
		return;
	}
	let sel = S.getSelection();
	let toggleOff: Layer | null = null;
	if (e.shiftKey) {
		if (sel.includes(hit)) toggleOff = hit;
		else {
			sel = [...sel, hit];
			S.setSelection(sel);
		}
	} else if (!sel.includes(hit)) {
		sel = [hit];
		S.setSelection(sel);
	}
	action = {
		type: "move",
		p0: p,
		sx: e.clientX,
		sy: e.clientY,
		els: S.topmostOnly(sel).filter((el) => !S.isLocked(el)),
		toggleOff,
		alt: e.altKey,
		moved: false,
		starts: [],
		bounds: null,
		targets: null,
	};
}

function startTransform(handle: string, p: Point) {
	const sel = S.topmostOnly(S.getSelection()).filter((el) => !S.isLocked(el) && !S.isHidden(el));
	if (!sel.length) return;
	if (handle === "rotate") {
		const b = S.selectionBounds(sel);
		if (!b) return;
		const center = sel.length === 1 ? S.worldCenter(sel[0]) : { x: b.cx, y: b.cy };
		action = {
			type: "rotate",
			center,
			a0: Math.atan2(p.y - center.y, p.x - center.x),
			starts: sel.map((el) => ({ el, g: S.getGeom(el), c: S.worldCenter(el) })),
			moved: false,
		};
		return;
	}
	if (!isHandleName(handle)) return;
	const [hx, hy] = HANDLES[handle];
	if (sel.length === 1) {
		const el = sel[0];
		action = {
			type: "resize",
			el,
			hx,
			hy,
			g: S.getGeom(el),
			pmInv: S.parentMatrix(el).inverse(),
			fs: parseFloat(getComputedStyle(el).fontSize),
			layerType: S.typeOf(el),
			textAuto: S.isTextAuto(el),
			moved: false,
		};
	} else {
		const b = S.selectionBounds(sel);
		if (!b) return;
		action = { type: "scale", hx, hy, b, starts: S.captureStarts(sel), moved: false };
	}
}

function doMove(a: MoveAction, p: Point, e: PointerEvent) {
	if (!a.moved) {
		if (Math.hypot(e.clientX - a.sx, e.clientY - a.sy) < 3 || !a.els.length) return;
		a.moved = true;
		if (a.alt) {
			a.els = S.duplicateLayers(a.els, 0);
			S.setSelection(a.els);
		}
		a.starts = a.els.map((el) => ({ el, g: S.getGeom(el) }));
		a.bounds = S.selectionBounds(a.els);
		a.targets = S.settings.snapObjects ? S.snapTargets(a.els) : null;
	}
	let dx = p.x - a.p0.x;
	let dy = p.y - a.p0.y;
	if (e.shiftKey) {
		if (Math.abs(dx) > Math.abs(dy)) dy = 0;
		else dx = 0;
	}
	const snapped = snapDelta(a.bounds, dx, dy, e.ctrlKey || e.metaKey ? null : a.targets);
	guides = { x: snapped.gx, y: snapped.gy };
	for (const s of a.starts) {
		const [lx, ly] = S.toParentDelta(s.el, snapped.dx, snapped.dy);
		S.setGeom(s.el, { x: s.g.x + lx, y: s.g.y + ly });
	}
}

function doResize(a: ResizeAction, p: Point, e: PointerEvent) {
	const { el, g, hx } = a;
	const isText = a.layerType === "text";
	const hy = isText && !a.hy ? 1 : a.hy; // text keeps its top edge fixed when the width changes
	const pp = a.pmInv.transformPoint(new DOMPoint(p.x, p.y));
	const rad = (g.rot * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	const rotate = (x: number, y: number): Point => ({ x: cos * x - sin * y, y: sin * x + cos * y });
	const c0 = { x: g.x + g.w / 2, y: g.y + g.h / 2 };
	const fromCenter = e.altKey;
	const off = rotate(-hx * (g.w / 2), -hy * (g.h / 2));
	const anchor = fromCenter ? c0 : { x: c0.x + off.x, y: c0.y + off.y };
	const vx = pp.x - anchor.x;
	const vy = pp.y - anchor.y;
	const lx = cos * vx + sin * vy;
	const ly = -sin * vx + cos * vy;
	const k = fromCenter ? 2 : 1;
	let w = hx ? Math.max(1, hx * lx * k) : g.w;
	let h = a.hy ? Math.max(1, a.hy * ly * k) : g.h;
	if (e.shiftKey || S.settings.constrain) {
		if (hx && a.hy) {
			const s = Math.max(w / g.w, h / g.h);
			[w, h] = [g.w * s, g.h * s];
		} else if (hx) h = (g.h * w) / g.w;
		else w = (g.w * h) / g.h;
	}

	if (isText) {
		if (hx && a.hy) {
			el.style.fontSize = S.px(a.fs * (w / g.w));
			if (!a.textAuto) S.setTextWidth(el, w);
		} else if (hx) S.setTextWidth(el, w);
		const m = S.getGeom(el);
		[w, h] = [m.w, m.h];
	} else {
		if (a.layerType === "group") {
			const cur = S.getGeom(el);
			S.scaleContents(el, w / cur.w, h / cur.h);
		}
		S.setGeom(el, { w, h });
		const m = S.getGeom(el);
		[w, h] = [m.w, m.h];
	}

	let center = c0;
	if (!fromCenter) {
		const o = rotate(hx * (w / 2), hy * (h / 2));
		center = { x: anchor.x + o.x, y: anchor.y + o.y };
	}
	S.setGeom(el, { x: center.x - w / 2, y: center.y - h / 2 });
}

function doScale(a: ScaleAction, p: Point, e: PointerEvent) {
	const { b, hx, hy } = a;
	const fromCenter = e.altKey;
	const anchor = fromCenter
		? { x: b.cx, y: b.cy }
		: { x: hx === 1 ? b.x : hx === -1 ? b.r : b.cx, y: hy === 1 ? b.y : hy === -1 ? b.b : b.cy };
	const k = fromCenter ? 2 : 1;
	let sx = hx && b.w > 0 ? Math.max(1, hx * (p.x - anchor.x) * k) / b.w : 1;
	let sy = hy && b.h > 0 ? Math.max(1, hy * (p.y - anchor.y) * k) / b.h : 1;
	if (e.shiftKey || S.settings.constrain) {
		if (hx && hy) sx = sy = Math.max(sx, sy);
		else if (hx) sy = sx;
		else sx = sy;
	}
	S.applyScale(a.starts, anchor, sx, sy);
}

function doRotate(a: RotateAction, p: Point, e: PointerEvent) {
	let delta = ((Math.atan2(p.y - a.center.y, p.x - a.center.x) - a.a0) * 180) / Math.PI;
	if (e.shiftKey) {
		if (a.starts.length === 1) {
			const r0 = a.starts[0].g.rot;
			delta = Math.round((r0 + delta) / 15) * 15 - r0;
		} else delta = Math.round(delta / 15) * 15;
	}
	a.delta = delta;
	const rad = (delta * Math.PI) / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	for (const s of a.starts) {
		const dx = s.c.x - a.center.x;
		const dy = s.c.y - a.center.y;
		S.setGeom(s.el, { rot: s.g.rot + delta });
		S.placeCenter(s.el, { x: a.center.x + dx * cos - dy * sin, y: a.center.y + dx * sin + dy * cos });
	}
}

const rectFrom = (a: Point, b: Point): Rect => ({
	x: Math.min(a.x, b.x),
	y: Math.min(a.y, b.y),
	w: Math.abs(b.x - a.x),
	h: Math.abs(b.y - a.y),
});

function makeShapeLayer(tool: string, box: Rect): Layer | null {
	if (tool === "rect" || tool === "ellipse") return S.createLayer(tool, box);
	if (tool === "html") return S.createLayer("html", { ...box, html: S.SAMPLE_HTML });
	if (tool.startsWith("shape:")) return S.createLayer("vector", { ...box, shape: tool.slice(6) });
	return null;
}

const toolAspect = (tool: string) => (tool.startsWith("shape:") ? S.shapeAspect(tool.slice(6)) : tool === "html" ? 220 / 64 : 1);

function doDraw(a: DrawAction, p: Point, e: PointerEvent) {
	const dx = p.x - a.p0.x;
	const dy = p.y - a.p0.y;
	if (!a.el && !a.rect && Math.hypot(dx, dy) * S.view.zoom < 3) return;
	a.moved = true;
	if (a.tool === "text") {
		a.rect = rectFrom(a.p0, p);
		return;
	}
	if (a.tool === "line") {
		let ang = Math.atan2(dy, dx);
		if (e.shiftKey) ang = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
		const len = Math.max(1, Math.hypot(dx, dy));
		const end = { x: a.p0.x + Math.cos(ang) * len, y: a.p0.y + Math.sin(ang) * len };
		if (!a.el) {
			a.el = S.createLayer("line", { x: a.p0.x, y: a.p0.y, w: len, h: 2 });
			S.artboard.append(a.el);
			S.setSelection([a.el]);
		}
		const thickness = S.getGeom(a.el).h;
		S.setGeom(a.el, { w: len, rot: (ang * 180) / Math.PI });
		S.setGeom(a.el, { x: (a.p0.x + end.x) / 2 - len / 2, y: (a.p0.y + end.y) / 2 - thickness / 2 });
		return;
	}
	let w = Math.abs(dx);
	let h = Math.abs(dy);
	if (e.shiftKey) {
		const aspect = toolAspect(a.tool);
		if (w / aspect > h) h = w / aspect;
		else w = h * aspect;
	}
	const box = { x: dx < 0 ? a.p0.x - w : a.p0.x, y: dy < 0 ? a.p0.y - h : a.p0.y, w: Math.max(1, w), h: Math.max(1, h) };
	if (!a.el) {
		a.el = makeShapeLayer(a.tool, box);
		if (!a.el) return; // not a drawing tool
		S.artboard.append(a.el);
		S.setSelection([a.el]);
	}
	S.setGeom(a.el, box);
}

function finishDraw(a: DrawAction) {
	let el = a.el;
	if (a.tool === "text") {
		const r = a.rect;
		el = r && r.w > 8 ? S.createLayer("text", { x: r.x, y: r.y, w: r.w }) : S.createLayer("text", { x: a.p0.x, y: a.p0.y });
		S.artboard.append(el);
		S.setTool("select");
		S.setSelection([el]);
		S.commit();
		S.startTextEdit(el);
		return;
	}
	if (!el) {
		if (a.tool === "line") el = S.createLayer("line", { x: a.p0.x, y: a.p0.y, w: 160, h: 2 });
		else {
			const aspect = toolAspect(a.tool);
			const w = a.tool === "html" ? 220 : 100;
			el = makeShapeLayer(a.tool, { x: a.p0.x, y: a.p0.y, w, h: w / aspect });
		}
		if (!el) return; // not a drawing tool
		S.artboard.append(el);
	}
	S.setTool("select");
	S.setSelection([el]);
	S.commit();
}

function doMarquee(a: MarqueeAction, p: Point) {
	marquee = rectFrom(a.p0, p);
	const r = marquee;
	const hits = S.layerChildren(S.artboard).filter((el) => {
		if (S.isHidden(el) || S.isLocked(el)) return false;
		const b = S.layerBounds(el);
		return b.x <= r.x + r.w && b.r >= r.x && b.y <= r.y + r.h && b.b >= r.y;
	});
	const next = [...new Set([...a.base, ...hits])];
	const key = next.map((e) => e.id).join(",");
	if (key !== a.last) {
		a.last = key;
		S.setSelection(next);
	}
}

function onPointerMove(e: PointerEvent) {
	const p = S.clientToArtboard(e.clientX, e.clientY);
	S.pointer = p;
	if (!action) {
		updateHover(e);
		S.invalidate("status");
		return;
	}
	switch (action.type) {
		case "pan":
			S.view.panX = action.px + e.clientX - action.sx;
			S.view.panY = action.py + e.clientY - action.sy;
			S.applyView();
			return;
		case "move":
			doMove(action, p, e);
			break;
		case "resize":
			action.moved = true;
			doResize(action, p, e);
			break;
		case "scale":
			action.moved = true;
			doScale(action, p, e);
			break;
		case "rotate":
			action.moved = true;
			doRotate(action, p, e);
			break;
		case "draw":
			doDraw(action, p, e);
			break;
		case "marquee":
			doMarquee(action, p);
			break;
	}
	S.invalidate(["overlay", "props", "status"]);
}

function onPointerUp() {
	if (!action) return;
	const a = action;
	action = null;
	vp.classList.remove("panning");
	guides = { x: [], y: [] };
	marquee = null;
	if (a.type === "move") {
		if (a.moved) S.commit();
		else if (a.toggleOff) S.setSelection(S.getSelection().filter((s) => s !== a.toggleOff));
	} else if (a.type === "resize" || a.type === "scale" || a.type === "rotate") {
		if (a.moved) S.commit();
	} else if (a.type === "draw") {
		finishDraw(a);
	}
	S.invalidate();
}

function updateHover(e: PointerEvent) {
	const target = targetElement(e);
	if (!target || !vp.contains(target)) return;
	const next = S.tool === "select" && !spaceDown ? pick(S.layerChain(target), e.ctrlKey || e.metaKey) : null;
	if (next !== S.hover) {
		S.hover = next;
		S.invalidate("overlay");
	}
}

function onDoubleClick(e: MouseEvent) {
	if (S.tool !== "select" || S.editingText) return;
	const chain = S.layerChain(targetElement(e));
	if (!chain.length || S.isLocked(chain[0])) return;
	const sel = S.getSelection();
	const idx = chain.findIndex((c) => sel.includes(c));
	if (idx > 0)
		S.setSelection([chain[idx - 1]]); // step into the group
	else if (idx === 0 && S.typeOf(chain[0]) === "text") S.startTextEdit(chain[0]);
}

// ---------- Text editing ----------
const onTextInput = () => S.invalidate(["overlay", "status"]);
const onTextKey = (e: KeyboardEvent) => {
	e.stopPropagation();
	if (e.key === "Escape") {
		e.preventDefault();
		S.finishTextEdit();
		vp.focus({ preventScroll: true });
	}
};
const onTextBlur = () => S.finishTextEdit();

S.startTextEdit = (el, selectAll = true) => {
	if (S.editingText === el) return;
	S.finishTextEdit();
	S.editingText = el;
	S.selection = [el];
	try {
		el.contentEditable = "plaintext-only";
	} catch {
		el.contentEditable = "true";
	}
	el.spellcheck = false;
	el.focus();
	const range = document.createRange();
	range.selectNodeContents(el);
	if (!selectAll) range.collapse(false);
	const s = getSelection();
	s?.removeAllRanges();
	s?.addRange(range);
	el.addEventListener("input", onTextInput);
	el.addEventListener("keydown", onTextKey);
	el.addEventListener("blur", onTextBlur);
	S.emit("selection");
	S.invalidate();
};

S.finishTextEdit = () => {
	const el = S.editingText;
	if (!el) return;
	S.editingText = null;
	el.removeEventListener("input", onTextInput);
	el.removeEventListener("keydown", onTextKey);
	el.removeEventListener("blur", onTextBlur);
	el.removeAttribute("contenteditable");
	el.removeAttribute("spellcheck");
	// biome-ignore lint/performance/useDomNodeTextContent: innerText turns contenteditable <br>/<div> line breaks into "\n"
	if (el.children.length) el.textContent = el.innerText; // flatten any <br>/<div> from rich editing
	getSelection()?.removeAllRanges();
	if (!el.textContent?.trim()) {
		el.remove();
		S.selection = S.selection.filter((x) => x !== el);
	}
	S.commit();
};

// ---------- Setup ----------
S.initCanvas = () => {
	vp = S.$("#viewport");
	world = S.$("#world");
	overlay = S.$<SVGSVGElement>("#overlay");
	vp.dataset.tool = "select";

	vp.addEventListener("pointerdown", onPointerDown);
	window.addEventListener("pointermove", onPointerMove);
	window.addEventListener("pointerup", onPointerUp);
	window.addEventListener("pointercancel", onPointerUp);
	vp.addEventListener("dblclick", onDoubleClick);
	vp.addEventListener("pointerleave", () => {
		if (S.hover && !action) {
			S.hover = null;
			S.invalidate("overlay");
		}
	});

	vp.addEventListener(
		"wheel",
		(e) => {
			e.preventDefault();
			if (e.ctrlKey || e.metaKey) {
				S.zoomAt(S.view.zoom * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), e.clientX, e.clientY);
				return;
			}
			const k = e.deltaMode === 1 ? 16 : 1;
			S.view.panX -= (e.shiftKey ? e.deltaY : e.deltaX) * k;
			S.view.panY -= (e.shiftKey ? 0 : e.deltaY) * k;
			S.applyView();
		},
		{ passive: false },
	);

	vp.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		if (S.editingText) return;
		const target = targetElement(e);
		const hit = pick(S.layerChain(target), e.ctrlKey || e.metaKey);
		if (hit && !S.getSelection().includes(hit)) S.setSelection([hit]);
		if (!hit && !target?.closest("[data-handle]")) S.setSelection([]);
		S.showContextMenu(e.clientX, e.clientY);
	});

	const isTyping = (t: EventTarget | null) =>
		(t instanceof HTMLElement && t.isContentEditable) || (t instanceof Element && !!t.closest("input, textarea, select, .CodeMirror"));
	window.addEventListener("keydown", (e) => {
		if (e.code === "Space" && !isTyping(e.target) && !e.repeat) {
			spaceDown = true;
			vp.classList.add("space");
			e.preventDefault();
		}
	});
	window.addEventListener("keyup", (e) => {
		if (e.code === "Space") {
			spaceDown = false;
			vp.classList.remove("space");
		}
	});
	window.addEventListener("blur", () => {
		spaceDown = false;
		vp.classList.remove("space");
	});

	vp.addEventListener("dragover", (e) => {
		if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) {
			e.preventDefault();
			e.dataTransfer.dropEffect = "copy";
		}
	});
	vp.addEventListener("drop", (e) => {
		const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
		if (!files.length) return;
		e.preventDefault();
		void S.importImages(files, S.clientToArtboard(e.clientX, e.clientY));
	});
	S.artboard.addEventListener("dragstart", (e) => e.preventDefault());
	S.artboard.addEventListener("load", () => S.invalidate("overlay"), true);
	document.fonts?.addEventListener?.("loadingdone", () => S.invalidate(["overlay", "props"]));
	new ResizeObserver(() => S.invalidate("overlay")).observe(vp);

	S.on("render", (parts) => {
		if (parts.has("overlay")) renderOverlay();
		if (parts.has("status")) renderStatus();
	});
};
