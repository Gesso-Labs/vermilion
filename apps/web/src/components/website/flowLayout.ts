/* Pure layout of the Screens view: the project's screens in columns by link depth from "/", and the links between
   them as edges. No DOM here; ScreensView draws the result. */
import type { ScreenFlow } from "@design-studio/workspace";

export const CARD_W = 240;
/** The thumbnail keeps the desktop preview's 16:10. */
export const THUMB_H = 150;
export const CARD_H = THUMB_H + 52;
const COL_GAP = 150;
const ROW_GAP = 56;
/** Room around the cards for same-column arcs and edge labels. */
export const PAD = 96;

/** The desktop page each thumbnail renders, scaled down to the card. */
export const THUMB_PAGE = { width: 1440, height: 900 };

export type ScreenLink = ScreenFlow["links"][number];

export interface FlowNode {
	route: string;
	title: string | null;
	/** The page file; null for a link target without a page. */
	file: string | null;
	dynamic: boolean;
	/** A link points here but no page exists (a broken link). */
	missing: boolean;
	depth: number;
	x: number;
	y: number;
}

export interface FlowEdge {
	id: string;
	/** Drawn from `a` to `b`; `links` holds one or both directions. */
	a: string;
	b: string;
	links: ScreenLink[];
	/** Links in both directions: arrows on both ends. */
	both: boolean;
	/** Only shared navigation (a sidebar or header on most screens) links these two screens. */
	nav: boolean;
	/** The target has no page. */
	broken: boolean;
}

export interface FlowLayout {
	nodes: FlowNode[];
	edges: FlowEdge[];
	width: number;
	height: number;
	/** Files whose links show on most screens (the app's navigation), e.g. "components/sidebar.tsx". */
	navFiles: string[];
}

export const isDynamic = (route: string) => route.includes("[");
const fileOf = (at: string) => at.replace(/:\d+$/, "");
const byRoute = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Files that link from most screens: shared navigation, which would otherwise tie every screen to every other one.
 * Only apps with a few screens have it; a page's own file never counts.
 */
function navigationFiles(flow: ScreenFlow): Set<string> {
	const screens = flow.screens.length;
	const nav = new Set<string>();
	if (screens < 4) return nav;
	const pageFiles = new Set(flow.screens.map((s) => s.file));
	const from = new Map<string, Set<string>>();
	for (const link of flow.links) {
		const file = fileOf(link.at);
		if (pageFiles.has(file)) continue;
		const set = from.get(file) ?? new Set<string>();
		set.add(link.from);
		from.set(file, set);
	}
	for (const [file, set] of from) if (set.size >= Math.ceil(screens * 0.6)) nav.add(file);
	return nav;
}

/** Breadth-first depth from `roots` along `links`. */
function depths(roots: readonly string[], links: readonly ScreenLink[]): Map<string, number> {
	const out = new Map<string, string[]>();
	for (const l of links) out.set(l.from, [...(out.get(l.from) ?? []), l.to]);
	const depth = new Map<string, number>(roots.map((r) => [r, 0]));
	const queue = [...roots];
	for (let i = 0; i < queue.length; i++) {
		const route = queue[i];
		const d = depth.get(route) ?? 0;
		for (const to of out.get(route) ?? []) {
			if (depth.has(to)) continue;
			depth.set(to, d + 1);
			queue.push(to);
		}
	}
	return depth;
}

export function layoutFlow(flow: ScreenFlow): FlowLayout {
	const nav = navigationFiles(flow);
	const isNav = (l: ScreenLink) => nav.has(fileOf(l.at));
	const screens = new Map(flow.screens.map((s) => [s.route, s]));
	const content = flow.links.filter((l) => !isNav(l));

	// Roots: "/" when there is one, else the screens nothing links to (or the first one).
	let roots = screens.has("/") ? ["/"] : flow.screens.filter((s) => !flow.links.some((l) => l.to === s.route)).map((s) => s.route);
	if (roots.length === 0 && flow.screens.length > 0) roots = [flow.screens[0].route];

	// Depth by content links first (the app's real paths), then by any link, then after everything else.
	const byContent = depths(roots, content);
	const byAny = depths(roots, flow.links);
	const depth = new Map<string, number>();
	for (const s of flow.screens) {
		const d = byContent.get(s.route) ?? byAny.get(s.route);
		if (d !== undefined) depth.set(s.route, d);
	}
	const maxKnown = Math.max(0, ...depth.values());
	for (const s of flow.screens) if (!depth.has(s.route)) depth.set(s.route, maxKnown + 1);

	// Broken targets sit one column after the first screen that links to them.
	for (const l of flow.links) {
		if (screens.has(l.to)) continue;
		const d = (depth.get(l.from) ?? 0) + 1;
		depth.set(l.to, Math.min(depth.get(l.to) ?? d, d));
	}

	// Columns; each one ordered by where its screens' sources sit (one left-to-right pass), then by route.
	const columns: string[][] = [];
	for (const [route, d] of depth) {
		columns[d] ??= [];
		columns[d].push(route);
	}
	const row = new Map<string, number>();
	for (const [i, col] of columns.entries()) {
		if (!col) {
			columns[i] = [];
			continue;
		}
		const weight = (route: string) => {
			const rows = flow.links.filter((l) => l.to === route && row.has(l.from)).map((l) => row.get(l.from) ?? 0);
			return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.POSITIVE_INFINITY;
		};
		const weights = new Map(col.map((r) => [r, weight(r)]));
		col.sort((a, b) => (weights.get(a) ?? 0) - (weights.get(b) ?? 0) || byRoute(a, b));
		for (const [j, route] of col.entries()) row.set(route, j);
	}
	const filled = columns.filter((c) => c.length > 0);
	const tallest = Math.max(1, ...filled.map((c) => c.length));
	const columnHeight = (n: number) => n * CARD_H + (n - 1) * ROW_GAP;

	const nodes: FlowNode[] = [];
	for (const [i, col] of filled.entries()) {
		const top = (columnHeight(tallest) - columnHeight(col.length)) / 2;
		for (const [j, route] of col.entries()) {
			const screen = screens.get(route);
			nodes.push({
				route,
				title: screen?.title ?? null,
				file: screen?.file ?? null,
				dynamic: isDynamic(route),
				missing: !screen,
				depth: i,
				x: PAD + i * (CARD_W + COL_GAP),
				y: PAD + top + j * (CARD_H + ROW_GAP),
			});
		}
	}

	// One edge per pair of screens: content links win over navigation; links both ways share it.
	const edges = new Map<string, FlowEdge>();
	const position = new Map(nodes.map((n) => [n.route, n]));
	const order = (r: string) => {
		const n = position.get(r);
		return n ? n.depth * 10_000 + n.y : 0;
	};
	for (const link of [...content, ...flow.links.filter(isNav)]) {
		const [a, b] = order(link.from) <= order(link.to) ? [link.from, link.to] : [link.to, link.from];
		const id = `${a}\u0000${b}`;
		const nav = isNav(link);
		const edge = edges.get(id);
		if (!edge) {
			edges.set(id, { id, a: link.from, b: link.to, links: [link], both: false, nav, broken: !screens.has(link.to) });
		} else if (edge.nav === nav && !edge.links.some((l) => l.from === link.from)) {
			edge.links.push(link);
			edge.both = true;
		}
	}

	const width = PAD * 2 + filled.length * CARD_W + Math.max(0, filled.length - 1) * COL_GAP;
	const height = PAD * 2 + columnHeight(tallest);
	return { nodes, edges: [...edges.values()], width, height, navFiles: [...nav].sort(byRoute) };
}

export interface EdgeGeometry {
	d: string;
	/** Where the label goes (the curve's midpoint). */
	mid: { x: number; y: number };
}

/** The connector between two cards: side to side across columns, an arc off the right edge within one. */
export function edgePath(from: FlowNode, to: FlowNode): EdgeGeometry {
	const y1 = from.y + CARD_H / 2;
	const y2 = to.y + CARD_H / 2;
	let p0: [number, number];
	let p3: [number, number];
	let c1: [number, number];
	let c2: [number, number];
	if (from.depth === to.depth) {
		const x = from.x + CARD_W;
		const bulge = 36 + 0.18 * Math.abs(y2 - y1);
		p0 = [x, y1];
		p3 = [x, y2];
		c1 = [x + bulge, y1];
		c2 = [x + bulge, y2];
	} else {
		const forward = to.depth > from.depth;
		const x1 = forward ? from.x + CARD_W : from.x;
		const x2 = forward ? to.x : to.x + CARD_W;
		const k = Math.max(48, Math.abs(x2 - x1) / 2) * (forward ? 1 : -1);
		p0 = [x1, y1];
		p3 = [x2, y2];
		c1 = [x1 + k, y1];
		c2 = [x2 - k, y2];
	}
	const mid = { x: (p0[0] + 3 * c1[0] + 3 * c2[0] + p3[0]) / 8, y: (p0[1] + 3 * c1[1] + 3 * c2[1] + p3[1]) / 8 };
	return { d: `M${p0[0]},${p0[1]} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p3[0]},${p3[1]}`, mid };
}
