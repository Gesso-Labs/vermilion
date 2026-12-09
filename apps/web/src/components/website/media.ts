/* Pure helpers for the images and videos of a code project: which files they are, what can be uploaded, and how
   they are described. */
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, type MediaFile, VIDEO_TYPES } from "@design-studio/workspace";

export type MediaKind = MediaFile["kind"];

/** Every accepted type by its file extension ("jpeg" too: browsers name some JPEGs so). */
const TYPE_BY_EXTENSION = new Map<string, { type: string; kind: MediaKind }>([
	...Object.entries(IMAGE_TYPES).map(([type, ext]): [string, { type: string; kind: MediaKind }] => [ext, { type, kind: "image" }]),
	["jpeg", { type: "image/jpeg", kind: "image" }],
	...Object.entries(VIDEO_TYPES).map(([type, ext]): [string, { type: string; kind: MediaKind }] => [ext, { type, kind: "video" }]),
]);

const extension = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** Whether a project file is an image or video the Code view shows (by its extension), or null. SVG is code: it opens in the editor. */
export const mediaKindOf = (path: string): MediaKind | null => {
	const ext = extension(path);
	return ext === "svg" ? null : (TYPE_BY_EXTENSION.get(ext)?.kind ?? null);
};

/** The folders uploads land in (and the summary's "Media" filter shows). */
export const MEDIA_FOLDERS = ["public/images", "public/videos"] as const;
export const isInMediaFolder = (path: string) => MEDIA_FOLDERS.some((folder) => path.startsWith(`${folder}/`));

const formats = (types: Record<string, string>) =>
	Object.values(types)
		.map((ext) => (ext === "jpg" ? "JPEG" : ext.toUpperCase()))
		.join(", ");
export const MEDIA_ACCEPT = [...Object.keys(IMAGE_TYPES), ...Object.keys(VIDEO_TYPES)].join(",");

/** An upload the site can take (with the type to send it as), or why not. */
export type MediaCheck = { ok: true; type: string; kind: MediaKind } | { ok: false; error: string };

/** Checks a file against the upload contract before it is sent. */
export function checkMedia(file: { name: string; type: string; size: number }): MediaCheck {
	const byType: MediaKind | null = Object.hasOwn(IMAGE_TYPES, file.type) ? "image" : Object.hasOwn(VIDEO_TYPES, file.type) ? "video" : null;
	const byExtension = TYPE_BY_EXTENSION.get(extension(file.name));
	// Browsers leave the type empty for extensions they don't know (AVIF on some systems): the extension decides then.
	const match = byType ? { type: file.type, kind: byType } : file.type === "" ? byExtension : undefined;
	if (!match) {
		if (file.type.startsWith("video/")) return { ok: false, error: `Videos can be ${formats(VIDEO_TYPES)}.` };
		if (file.type.startsWith("image/")) return { ok: false, error: `Images can be ${formats(IMAGE_TYPES)}.` };
		return { ok: false, error: `Not an image or video the site can use (${formats(IMAGE_TYPES)}, ${formats(VIDEO_TYPES)}).` };
	}
	const limit = match.kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
	if (file.size > limit) {
		return { ok: false, error: `${formatBytes(file.size)} is too large: ${match.kind}s can be up to ${formatBytes(limit)}.` };
	}
	return { ok: true, ...match };
}

/** "820 B", "14.2 KB", "3.1 MB". */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** "0:07", "1:04:09". */
export function formatDuration(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = String(total % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** The prompt "Use in the site" puts in the agent's composer. */
export function mediaPrompt(media: Pick<MediaFile, "path" | "kind">): string {
	return media.kind === "video" ? `Use ${media.path} as the hero background video.` : `Use ${media.path} in the site, where it fits best.`;
}
