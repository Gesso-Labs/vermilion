"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { devicesFor, type Viewport } from "./viewports";

interface PreviewStageProps {
	/** The running dev server, e.g. "http://localhost:4510". */
	url: string;
	route: string;
	viewport: Viewport;
	/** Bumped by "Reload preview": loads the page again. */
	reloadKey: number;
	/** "compiling": Next.js rebuilds after a change ("Updating…"); "updated": an agent edit's hot reload just landed. */
	status: "compiling" | "updated" | null;
}

/** Between frames; keep in sync with .site-stage-frames (whose padding contentRect already excludes). */
const GAP = 24;
/** The label row above each frame plus its gap. */
const LABEL = 24;
/** A page that never reports `load` (a hung dev server) is shown anyway after this long. */
const LOAD_TIMEOUT = 15_000;

const EASE = [0.2, 0, 0, 1] as const;

/** While a restarted dev server doesn't answer yet, it's asked again this often… */
const SERVER_RETRY_MS = 400;
/** …for at most this long; after that the page is loaded anyway (it shows whatever the server says). */
const SERVER_WAIT_MS = 20_000;

/**
 * Resolves true once the dev server answers on `src` (any status: an opaque cross-origin answer is enough), or after
 * SERVER_WAIT_MS; false when aborted.
 */
async function waitForServer(src: string, signal: AbortSignal): Promise<boolean> {
	const deadline = Date.now() + SERVER_WAIT_MS;
	while (!signal.aborted) {
		try {
			await fetch(src, { mode: "no-cors", cache: "no-store", signal });
			return true;
		} catch {
			if (signal.aborted) return false;
			if (Date.now() > deadline) return true;
			const { promise, resolve } = Promise.withResolvers<void>();
			window.setTimeout(resolve, SERVER_RETRY_MS);
			await promise;
		}
	}
	return false;
}

/**
 * The site in device frames: each iframe gets its device's real CSS width and is scaled down (never up) to fit the
 * stage, all frames by the same factor so their sizes compare truthfully. Frames fill the stage's height. Switching
 * viewports animates the frames' sizes; another page (or a reload) loads behind the current one and cross-fades in.
 */
export function PreviewStage({ url, route, viewport, reloadKey, status }: PreviewStageProps) {
	const ref = useRef<HTMLDivElement>(null);
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	const devices = devicesFor(viewport);
	// The frame shown alone keeps its iframe through viewport switches (key "main"): it resizes and the page reflows,
	// without a reload. In "All three" it stays the device it was; only the other two load.
	const [mainDevice, setMainDevice] = useState(devices[0]?.id);
	if (devices.length === 1 && devices[0] && devices[0].id !== mainDevice) setMainDevice(devices[0].id);
	const src = new URL(route, url).href;
	let frames = null;
	if (size) {
		const totalWidth = devices.reduce((sum, d) => sum + d.width, 0);
		const availableWidth = size.width - GAP * (devices.length - 1);
		const availableHeight = size.height - LABEL;
		const scale = Math.max(0.1, Math.min(1, availableWidth / totalWidth));
		const frameHeight = Math.max(200, Math.floor(availableHeight / scale));
		frames = devices.map((device) => (
			<motion.figure
				key={device.id === mainDevice ? "main" : device.id}
				layout="position"
				className="site-frame"
				data-testid="preview-frame"
				data-device={device.id}
				data-flash={status === "updated" || undefined}
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				exit={{ opacity: 0 }}
				transition={{ duration: 0.16, ease: EASE, layout: { duration: 0.24, ease: EASE } }}
			>
				<figcaption className="site-frame-label">
					<span className="site-frame-name">{device.label}</span>
					<AnimatePresence mode="wait" initial={false}>
						{status && (
							<motion.span
								key={status}
								className="site-frame-status"
								data-state={status}
								data-testid="preview-status"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.16 }}
							>
								{status === "compiling" ? "Updating…" : "Updated"}
							</motion.span>
						)}
					</AnimatePresence>
					<span className="site-frame-size">
						{device.width} px{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ""}
					</span>
				</figcaption>
				<DeviceScreen label={device.label} src={src} reloadKey={reloadKey} width={device.width} height={frameHeight} scale={scale} />
			</motion.figure>
		));
	}

	return (
		<div ref={ref} className="site-stage-frames" data-viewport={viewport}>
			<AnimatePresence initial={false} mode="popLayout">
				{frames}
			</AnimatePresence>
		</div>
	);
}

interface Layer {
	id: number;
	src: string;
	loaded: boolean;
}

interface DeviceScreenProps {
	label: string;
	src: string;
	reloadKey: number;
	width: number;
	height: number;
	scale: number;
}

/**
 * One device's page. A new page (or a reload) opens in a layer above the current one, invisible until it has loaded,
 * then fades in; the old layer goes once it's covered. So the preview never flashes blank between pages.
 */
function DeviceScreen({ label, src, reloadKey, width, height, scale }: DeviceScreenProps) {
	const nextId = useRef(1);
	const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, src, loaded: false }]);
	const shown = useRef({ src, reloadKey });

	useEffect(() => {
		const reload = shown.current.src === src && shown.current.reloadKey !== reloadKey;
		if (shown.current.src === src && !reload) return;
		shown.current = { src, reloadKey };
		const open = () => {
			const id = nextId.current++;
			// Keep the page on screen (the newest loaded layer) under the new one; drop pending ones it replaces.
			setLayers((current) => [...current.filter((l) => l.loaded).slice(-1), { id, src, loaded: false }]);
		};
		if (!reload) {
			open();
			return;
		}
		// A reload follows a restart of Next (config change): load the page only once the server answers again, or the
		// new layer would be the browser's error page, shown as "loaded" over the good one.
		const controller = new AbortController();
		void waitForServer(src, controller.signal).then((up) => {
			if (up) open();
		});
		return () => controller.abort();
	}, [src, reloadKey]);

	const markLoaded = useCallback(
		(id: number) =>
			setLayers((current) =>
				current.some((l) => l.id === id && !l.loaded) ? current.map((l) => (l.id === id ? { ...l, loaded: true } : l)) : current,
			),
		[],
	);

	// A layer that never loads is shown anyway.
	const pendingId = layers.find((l) => !l.loaded)?.id;
	useEffect(() => {
		if (pendingId === undefined) return;
		const timer = window.setTimeout(() => markLoaded(pendingId), LOAD_TIMEOUT);
		return () => window.clearTimeout(timer);
	}, [pendingId, markLoaded]);

	const top = layers.at(-1);
	return (
		<div className="site-screen" style={{ width: width * scale, height: height * scale }}>
			{layers.map((layer) => {
				const current = layer === top;
				return (
					<motion.iframe
						key={layer.id}
						title={current ? `${label} preview` : `${label} preview (previous page)`}
						aria-hidden={current ? undefined : true}
						tabIndex={current ? undefined : -1}
						src={layer.src}
						className="site-iframe"
						style={{ width, height, transform: `scale(${scale})`, zIndex: layer.id + 1 }}
						initial={{ opacity: 0 }}
						animate={{ opacity: layer.loaded ? 1 : 0 }}
						transition={{ duration: 0.2, ease: EASE }}
						onLoad={() => markLoaded(layer.id)}
						onAnimationComplete={() => {
							// Covered: the layers below the newest loaded one can go.
							if (current && layer.loaded) setLayers((all) => (all.length > 1 && all.at(-1)?.id === layer.id ? [layer] : all));
						}}
					/>
				);
			})}
		</div>
	);
}
