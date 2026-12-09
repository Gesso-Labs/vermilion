"use client";

import type { ScreenFlow } from "@design-studio/workspace";
import {
	type CSSProperties,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { getFlow } from "@/lib/api";
import { FitIcon, MinusIcon, PlusIcon } from "../ui/icons";
import { errorMessage } from "../workspace/WorkspaceContext";
import { CARD_H, CARD_W, edgePath, type FlowEdge, type FlowLayout, type FlowNode, layoutFlow, THUMB_H, THUMB_PAGE } from "./flowLayout";

/** Live changes settle this long before the map is read again. */
const REFRESH_MS = 600;
const ZOOM = { min: 0.2, max: 2, step: 1.25 };
/** Space kept free around the map when it fits the view (the controls sit in the corners). */
const FIT_MARGIN = 56;

type FlowState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; flow: ScreenFlow };

/** The screen flow, read when the view first shows and again (debounced) after live changes while it shows. */
function useFlow(workspaceId: string, projectId: string, active: boolean, refreshKey: number) {
	const [state, setState] = useState<FlowState>({ kind: "loading" });
	const stale = useRef(true);
	const seenKey = useRef(refreshKey);
	const seq = useRef(0);
	const loaded = state.kind === "ready";

	const load = useCallback(async () => {
		stale.current = false;
		const id = ++seq.current;
		try {
			const flow = await getFlow(workspaceId, projectId);
			if (id === seq.current) setState({ kind: "ready", flow });
		} catch (err) {
			// A failed refresh keeps the map it has; only a first read shows the error.
			if (id === seq.current) setState((s) => (s.kind === "ready" ? s : { kind: "error", message: errorMessage(err) }));
		}
	}, [workspaceId, projectId]);

	useEffect(() => {
		if (seenKey.current !== refreshKey) {
			seenKey.current = refreshKey;
			stale.current = true;
		}
		if (!active || !stale.current) return;
		const timer = window.setTimeout(() => void load(), loaded ? REFRESH_MS : 0);
		return () => window.clearTimeout(timer);
	}, [active, refreshKey, loaded, load]);

	const retry = useCallback(() => {
		setState({ kind: "loading" });
		void load();
	}, [load]);

	return { state, retry };
}

interface ScreensViewProps {
	workspaceId: string;
	projectId: string;
	/** The view shows: thumbnails load and live changes re-read the map. */
	active: boolean;
	/** Bumped on `pages` and `files` events. */
	refreshKey: number;
	/** The running dev server (thumbnails render from it), or null. */
	devUrl: string | null;
	/** The route the preview shows, marked on its card. */
	route: string;
	onOpenRoute(route: string): void;
	onOpenCode(path: string, line: number | null): void;
}

/** Screens: every page of the project as a card, in columns by link depth from "/", with the links between them. */
export function ScreensView({ workspaceId, projectId, active, refreshKey, devUrl, route, onOpenRoute, onOpenCode }: ScreensViewProps) {
	const { state, retry } = useFlow(workspaceId, projectId, active, refreshKey);
	const layout = useMemo(() => (state.kind === "ready" ? layoutFlow(state.flow) : null), [state]);

	if (state.kind === "loading") {
		return (
			<div className="site-stage-center" aria-busy="true" data-testid="screens-loading">
				<div className="site-stage-message">
					<p className="site-stage-body">Reading the screens…</p>
				</div>
			</div>
		);
	}
	if (state.kind === "error") {
		return (
			<div className="site-stage-center">
				<div className="site-stage-message" role="alert">
					<h2 className="site-stage-title">Couldn&apos;t read the screens</h2>
					<p className="site-stage-body">{state.message}</p>
					<div className="site-stage-actions">
						<button type="button" className="vm-btn is-small" onClick={retry}>
							Try again
						</button>
					</div>
				</div>
			</div>
		);
	}
	if (!layout || state.flow.screens.length === 0) {
		return (
			<div className="site-stage-center" data-testid="screens-empty">
				<div className="site-stage-message">
					<h2 className="site-stage-title">No screens yet</h2>
					<p className="site-stage-body">
						Every page in app/ is a screen, and the links between pages connect them here. Ask the agent to add a page.
					</p>
				</div>
			</div>
		);
	}
	return (
		<FlowMap
			layout={layout}
			linkCount={state.flow.links.length}
			active={active}
			devUrl={devUrl}
			route={route}
			onOpenRoute={onOpenRoute}
			onOpenCode={onOpenCode}
		/>
	);
}

interface Camera {
	x: number;
	y: number;
	k: number;
}

const clampZoom = (k: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, k));

function fitCamera(layout: FlowLayout, width: number, height: number): Camera {
	const k = clampZoom(Math.min(1, (width - FIT_MARGIN * 2) / layout.width, (height - FIT_MARGIN * 2) / layout.height));
	return { k, x: (width - layout.width * k) / 2, y: (height - layout.height * k) / 2 };
}

/** "/x:12" → the file and line of a link's source. */
function parseAt(at: string): { path: string; line: number | null } {
	const match = /^(.*):(\d+)$/.exec(at);
	return match ? { path: match[1], line: Number(match[2]) } : { path: at, line: null };
}

interface FlowMapProps {
	layout: FlowLayout;
	linkCount: number;
	active: boolean;
	devUrl: string | null;
	route: string;
	onOpenRoute(route: string): void;
	onOpenCode(path: string, line: number | null): void;
}

/** The map: a light canvas (drag or scroll to pan, Ctrl+scroll or the controls to zoom). */
function FlowMap({ layout, linkCount, active, devUrl, route, onOpenRoute, onOpenCode }: FlowMapProps) {
	const viewRef = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);
	const [camera, setCamera] = useState<Camera | null>(null);
	/** The user panned or zoomed: layout and size changes stop re-fitting. */
	const moved = useRef(false);
	const [showNav, setShowNav] = useState(false);
	const [hotNode, setHotNode] = useState<string | null>(null);
	const [hotEdge, setHotEdge] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);

	useEffect(() => {
		const el = viewRef.current;
		if (!el) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry && entry.contentRect.width > 0) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		if (size && !moved.current) setCamera(fitCamera(layout, size.width, size.height));
	}, [layout, size]);

	const fit = useCallback(() => {
		if (!size) return;
		moved.current = false;
		setCamera(fitCamera(layout, size.width, size.height));
	}, [layout, size]);

	/** Zooms by `factor` around a point of the view (its centre by default). */
	const zoomBy = useCallback(
		(factor: number, at?: { x: number; y: number }) => {
			moved.current = true;
			setCamera((c) => {
				if (!c || !size) return c;
				const k = clampZoom(c.k * factor);
				const px = at?.x ?? size.width / 2;
				const py = at?.y ?? size.height / 2;
				return { k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k };
			});
		},
		[size],
	);

	// Wheel: pan, or zoom with Ctrl/⌘ (and trackpad pinches, which arrive as Ctrl+wheel). Not passive, to keep the page still.
	useEffect(() => {
		const el = viewRef.current;
		if (!el) return;
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			if (e.ctrlKey || e.metaKey) {
				const rect = el.getBoundingClientRect();
				zoomBy(Math.exp(-e.deltaY * 0.0025), { x: e.clientX - rect.left, y: e.clientY - rect.top });
			} else {
				moved.current = true;
				setCamera((c) => (c ? { ...c, x: c.x - e.deltaX, y: c.y - e.deltaY } : c));
			}
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [zoomBy]);

	/** Drags the canvas from anywhere but a card or a control. */
	const startPan = (e: ReactPointerEvent<HTMLDivElement>) => {
		if (e.button !== 0 || (e.target instanceof Element && e.target.closest("button"))) return;
		const el = e.currentTarget;
		el.setPointerCapture(e.pointerId);
		let last = { x: e.clientX, y: e.clientY };
		setDragging(true);
		const move = (ev: PointerEvent) => {
			const dx = ev.clientX - last.x;
			const dy = ev.clientY - last.y;
			last = { x: ev.clientX, y: ev.clientY };
			moved.current = true;
			setCamera((c) => (c ? { ...c, x: c.x + dx, y: c.y + dy } : c));
		};
		const up = () => {
			setDragging(false);
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
			el.removeEventListener("pointercancel", up);
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
	};

	const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === "+" || e.key === "=") zoomBy(ZOOM.step);
		else if (e.key === "-") zoomBy(1 / ZOOM.step);
		else if (e.key === "0") fit();
		else return;
		e.preventDefault();
	};

	const nodes = useMemo(() => new Map(layout.nodes.map((n) => [n.route, n])), [layout]);
	const edges = useMemo(
		() =>
			layout.edges.flatMap((edge) => {
				const a = nodes.get(edge.a);
				const b = nodes.get(edge.b);
				return a && b ? [{ edge, ...edgePath(a, b) }] : [];
			}),
		[layout, nodes],
	);
	const shown = edges.filter(({ edge }) => showNav || !edge.nav);
	const touches = (edge: FlowEdge, r: string) => edge.a === r || edge.b === r;
	const hot = (edge: FlowEdge) => edge.id === hotEdge || (hotNode !== null && touches(edge, hotNode));
	const labelled = shown.find(({ edge }) => edge.id === hotEdge) ?? null;

	const screenCount = layout.nodes.filter((n) => !n.missing).length;
	const brokenCount = layout.nodes.filter((n) => n.missing).length;
	const navCount = edges.filter(({ edge }) => edge.nav).length;

	const openNode = (node: FlowNode) => {
		if (node.missing) {
			const source = layout.edges.find((e) => e.b === node.route)?.links.find((l) => l.to === node.route);
			if (source) {
				const { path, line } = parseAt(source.at);
				onOpenCode(path, line);
			}
		} else if (node.dynamic && node.file) {
			onOpenCode(node.file, null);
		} else {
			onOpenRoute(node.route);
		}
	};

	return (
		<div className="scr" data-testid="screens-map">
			<div
				ref={viewRef}
				className="scr-viewport"
				data-dragging={dragging || undefined}
				role="application"
				aria-roledescription="screen map"
				aria-label="Screens and the links between them. Drag or scroll to pan, Ctrl+scroll or + and − to zoom, 0 to fit."
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the map takes the zoom keys when focused.
				tabIndex={0}
				onPointerDown={startPan}
				onKeyDown={onKeyDown}
			>
				{camera && (
					<div
						className="scr-layer"
						style={{ width: layout.width, height: layout.height, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.k})` }}
					>
						<svg
							className="scr-edges"
							width={layout.width}
							height={layout.height}
							data-dim={hotNode || hotEdge ? "" : undefined}
							aria-hidden="true"
						>
							<defs>
								<marker id="scr-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
									<path
										d="M1,1 L9,5 L1,9"
										fill="none"
										stroke="context-stroke"
										strokeWidth="1.5"
										strokeLinecap="round"
										strokeLinejoin="round"
									/>
								</marker>
							</defs>
							{shown.map(({ edge, d }) => (
								<g
									key={edge.id}
									className="scr-edge"
									data-testid="screen-link"
									data-nav={edge.nav || undefined}
									data-broken={edge.broken || undefined}
									data-hot={hot(edge) || undefined}
									onPointerEnter={() => setHotEdge(edge.id)}
									onPointerLeave={() => setHotEdge((id) => (id === edge.id ? null : id))}
								>
									<path className="scr-edge-hit" d={d} />
									<path
										className="scr-edge-line"
										d={d}
										markerEnd="url(#scr-arrow)"
										markerStart={edge.both ? "url(#scr-arrow)" : undefined}
									/>
								</g>
							))}
						</svg>
						{layout.nodes.map((node) => (
							<ScreenCard
								key={node.route}
								node={node}
								active={active}
								devUrl={devUrl}
								current={node.route === route}
								hot={hotNode === node.route}
								onOpen={() => openNode(node)}
								onHot={(on) => setHotNode((r) => (on ? node.route : r === node.route ? null : r))}
							/>
						))}
					</div>
				)}
				{camera && labelled && (
					<EdgeLabel edge={labelled.edge} x={camera.x + labelled.mid.x * camera.k} y={camera.y + labelled.mid.y * camera.k} />
				)}
			</div>

			<div className="scr-bar scr-summary" data-testid="screens-summary">
				<span>
					{screenCount === 1 ? "1 screen" : `${screenCount} screens`} · {linkCount === 1 ? "1 link" : `${linkCount} links`}
					{brokenCount > 0 && <span className="scr-summary-broken"> · {brokenCount === 1 ? "1 broken" : `${brokenCount} broken`}</span>}
				</span>
				{navCount > 0 && (
					<button
						type="button"
						className="scr-toggle"
						aria-pressed={showNav}
						title={`Links in ${layout.navFiles.join(", ")}, which show on most screens`}
						onClick={() => setShowNav((v) => !v)}
					>
						Navigation links
					</button>
				)}
			</div>

			<div className="scr-bar scr-zoom" role="toolbar" aria-label="Zoom">
				<button type="button" className="icon-btn" title="Zoom out  −" aria-label="Zoom out" onClick={() => zoomBy(1 / ZOOM.step)}>
					<MinusIcon size={16} />
				</button>
				<button
					type="button"
					className="scr-zoom-value"
					title="Zoom to 100%"
					onClick={() => zoomBy(camera ? 1 / camera.k : 1)}
					data-testid="screens-zoom"
				>
					{Math.round((camera?.k ?? 1) * 100)}%
				</button>
				<button type="button" className="icon-btn" title="Zoom in  +" aria-label="Zoom in" onClick={() => zoomBy(ZOOM.step)}>
					<PlusIcon size={16} />
				</button>
				<button type="button" className="icon-btn" title="Fit the map  0" aria-label="Fit the map" onClick={fit}>
					<FitIcon size={16} />
				</button>
			</div>
		</div>
	);
}

/** What a hovered connector links: each direction's label, route and source. */
function EdgeLabel({ edge, x, y }: { edge: FlowEdge; x: number; y: number }) {
	return (
		<div className="scr-label" style={{ left: x, top: y }} data-broken={edge.broken || undefined} role="status">
			{edge.links.map((link) => (
				<span key={link.from} className="scr-label-row">
					<span className="scr-label-text">{link.label ?? "Link"}</span>
					<span className="scr-label-route">
						{link.from} → {link.to}
					</span>
					<span className="scr-label-at">{link.at}</span>
				</span>
			))}
		</div>
	);
}

interface ScreenCardProps {
	node: FlowNode;
	active: boolean;
	devUrl: string | null;
	current: boolean;
	hot: boolean;
	onOpen(): void;
	onHot(on: boolean): void;
}

/** A screen: its live thumbnail (the dev server's page, scaled down), title and route. */
function ScreenCard({ node, active, devUrl, current, hot, onOpen, onHot }: ScreenCardProps) {
	const [loaded, setLoaded] = useState(false);
	const src = devUrl && !node.dynamic && !node.missing ? new URL(node.route, devUrl).href : null;
	const live = active && src !== null;
	useEffect(() => {
		if (!live) setLoaded(false);
	}, [live]);

	let action: string;
	if (node.missing) action = `Broken link: no page at ${node.route}. Open the link in the code`;
	else if (node.dynamic) action = `${node.route} needs a value for its ${node.route.match(/\[[^\]]+\]/g)?.join(", ")}. Open its page file`;
	else action = `Preview ${node.route}`;

	const scale = CARD_W / THUMB_PAGE.width;
	return (
		<div
			className="scr-card"
			style={{ left: node.x, top: node.y, width: CARD_W, height: CARD_H } as CSSProperties}
			data-testid="screen-card"
			data-route={node.route}
			data-missing={node.missing || undefined}
			data-dynamic={node.dynamic || undefined}
			data-current={current || undefined}
			data-hot={hot || undefined}
		>
			<div className="scr-thumb" style={{ height: THUMB_H }}>
				{live && (
					<iframe
						className="scr-thumb-frame"
						src={src}
						title={`${node.route} thumbnail`}
						aria-hidden="true"
						tabIndex={-1}
						loading="lazy"
						data-loaded={loaded || undefined}
						style={{ width: THUMB_PAGE.width, height: THUMB_PAGE.height, transform: `scale(${scale})` }}
						onLoad={() => setLoaded(true)}
					/>
				)}
				{!loaded && (
					<span className="scr-thumb-empty">
						{node.missing ? "No page" : node.dynamic ? node.route : devUrl ? "Loading…" : "Starts with the dev server"}
					</span>
				)}
			</div>
			<div className="scr-meta">
				<span className="scr-title vm-ellipsis">{node.missing ? "Missing screen" : (node.title ?? node.route)}</span>
				<span className="scr-route vm-ellipsis">{node.route}</span>
			</div>
			<button
				type="button"
				className="scr-hit"
				aria-label={action}
				title={action}
				onClick={onOpen}
				onPointerEnter={() => onHot(true)}
				onPointerLeave={() => onHot(false)}
				onFocus={() => onHot(true)}
				onBlur={() => onHot(false)}
			/>
		</div>
	);
}
