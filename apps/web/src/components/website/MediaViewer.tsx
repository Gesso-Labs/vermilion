"use client";

import { useState } from "react";
import { formatBytes, formatDuration, type MediaKind } from "./media";

interface MediaViewerProps {
	/** Where the bytes load from (`rawFileUrl`). */
	src: string;
	kind: MediaKind;
	path: string;
	/** The file's size on disk; null while unknown. */
	bytes: number | null;
}

interface Facts {
	width: number;
	height: number;
	/** Seconds (videos only). */
	duration: number | null;
}

/**
 * An image or video of the project, shown in the Code view instead of the editor: the image centred on a neutral
 * ground, or the video with native controls (muted), with its dimensions, duration and size underneath.
 */
export function MediaViewer({ src, kind, path, bytes }: MediaViewerProps) {
	const [facts, setFacts] = useState<Facts | null>(null);
	const [failed, setFailed] = useState(false);
	const name = path.split("/").at(-1) ?? path;

	const details = [
		facts && facts.width > 0 ? `${facts.width} × ${facts.height}` : null,
		facts?.duration != null && Number.isFinite(facts.duration) ? formatDuration(facts.duration) : null,
		bytes ? formatBytes(bytes) : null,
	].filter((d): d is string => d !== null);

	return (
		<div className="site-media" data-testid="media-viewer" data-kind={kind}>
			<div className="site-media-stage">
				{failed ? (
					<p className="site-media-note">Couldn&apos;t show this file. It may have been moved or removed.</p>
				) : kind === "image" ? (
					// biome-ignore lint/performance/noImgElement: a project file at its own size from the local server, not a page image.
					<img
						className="site-media-item"
						src={src}
						// The local server answers only requests that carry the studio's Origin.
						crossOrigin="anonymous"
						alt={name}
						draggable={false}
						onLoad={(e) => setFacts({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight, duration: null })}
						onError={() => setFailed(true)}
					/>
				) : (
					<video
						className="site-media-item"
						src={src}
						crossOrigin="anonymous"
						controls
						muted
						playsInline
						preload="metadata"
						aria-label={name}
						onLoadedMetadata={(e) =>
							setFacts({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight, duration: e.currentTarget.duration })
						}
						onError={() => setFailed(true)}
					/>
				)}
			</div>
			<p className="site-media-facts" data-testid="media-facts">
				<span className="site-media-kind">{kind === "image" ? "Image" : "Video"}</span>
				{details.map((d) => (
					<span key={d}>{d}</span>
				))}
			</p>
		</div>
	);
}
