"use client";

import { useEffect, useRef, useState } from "react";
import { devicesFor, type Viewport } from "./viewports";

interface PreviewStageProps {
	/** The running dev server, e.g. "http://localhost:4510". */
	url: string;
	route: string;
	viewport: Viewport;
	/** Bumped by "Reload preview": remounts the frames. */
	reloadKey: number;
}

/** Between frames; keep in sync with .site-stage-frames (whose padding contentRect already excludes). */
const GAP = 24;
/** The label row above each frame plus its gap. */
const LABEL = 24;

/**
 * The site in device frames: each iframe gets its device's real CSS width and is scaled down (never up) to fit the
 * stage, all frames by the same factor so their sizes compare truthfully. Frames fill the stage's height.
 */
export function PreviewStage({ url, route, viewport, reloadKey }: PreviewStageProps) {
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
	const src = new URL(route, url).href;
	let frames = null;
	if (size) {
		const totalWidth = devices.reduce((sum, d) => sum + d.width, 0);
		const availableWidth = size.width - GAP * (devices.length - 1);
		const availableHeight = size.height - LABEL;
		const scale = Math.max(0.1, Math.min(1, availableWidth / totalWidth));
		const frameHeight = Math.max(200, Math.floor(availableHeight / scale));
		frames = devices.map((device) => (
			<figure key={device.id} className="site-frame" data-testid="preview-frame" data-device={device.id}>
				<figcaption className="site-frame-label">
					<span className="site-frame-name">{device.label}</span>
					<span className="site-frame-size">
						{device.width} px{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ""}
					</span>
				</figcaption>
				<div className="site-screen" style={{ width: device.width * scale, height: frameHeight * scale }}>
					<iframe
						key={reloadKey}
						title={`${device.label} preview`}
						src={src}
						className="site-iframe"
						style={{ width: device.width, height: frameHeight, transform: `scale(${scale})` }}
					/>
				</div>
			</figure>
		));
	}

	return (
		<div ref={ref} className="site-stage-frames" data-viewport={viewport}>
			{frames}
		</div>
	);
}
