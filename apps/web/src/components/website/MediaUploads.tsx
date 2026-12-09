"use client";

import type { MediaFile } from "@design-studio/workspace";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type DragEvent as ReactDragEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { uploadMedia } from "@/lib/api";
import { CloseIcon, PlusIcon } from "../ui/icons";
import { errorMessage } from "../workspace/WorkspaceContext";
import { checkMedia, formatBytes, MEDIA_ACCEPT } from "./media";

const EASE = [0.2, 0, 0, 1] as const;
/** Finished uploads kept in the list (newest first); older ones drop off. */
const MAX_FINISHED = 6;

interface UploadBase {
	id: number;
	name: string;
	bytes: number;
}
export type Upload =
	| (UploadBase & { state: "uploading"; progress: number })
	| (UploadBase & { state: "done"; media: MediaFile })
	| (UploadBase & { state: "error"; error: string });

export interface MediaUploads {
	/** Newest first. */
	uploads: readonly Upload[];
	/** Checks each file against the upload limits and uploads the ones that pass (all at once). */
	add(files: readonly File[]): void;
	dismiss(id: number): void;
}

/** Uploads images and videos into the project's public/ folder, with per-file progress and errors. */
export function useMediaUploads(workspaceId: string, projectId: string, onUploaded: (media: MediaFile) => void): MediaUploads {
	const [uploads, setUploads] = useState<readonly Upload[]>([]);
	const nextId = useRef(0);
	const controllers = useRef(new Map<number, AbortController>());
	const uploaded = useRef(onUploaded);
	useEffect(() => {
		uploaded.current = onUploaded;
	});

	// Leaving the editor: stop what is still uploading.
	useEffect(() => {
		const running = controllers.current;
		return () => {
			for (const controller of running.values()) controller.abort();
			running.clear();
		};
	}, []);

	const update = useCallback((id: number, next: (upload: Upload) => Upload) => {
		setUploads((prev) => {
			const updated = prev.map((u) => (u.id === id ? next(u) : u));
			const finished = updated.filter((u) => u.state !== "uploading");
			if (finished.length <= MAX_FINISHED) return updated;
			const drop = new Set(finished.slice(MAX_FINISHED).map((u) => u.id));
			return updated.filter((u) => !drop.has(u.id));
		});
	}, []);

	const add = useCallback(
		(files: readonly File[]) => {
			const started: Upload[] = [];
			for (const file of files) {
				const id = ++nextId.current;
				const base = { id, name: file.name, bytes: file.size };
				const check = checkMedia(file);
				if (!check.ok) {
					started.push({ ...base, state: "error", error: check.error });
					continue;
				}
				started.push({ ...base, state: "uploading", progress: 0 });
				const controller = new AbortController();
				controllers.current.set(id, controller);
				uploadMedia(workspaceId, projectId, file, (progress) => update(id, (u) => (u.state === "uploading" ? { ...u, progress } : u)), {
					type: check.type,
					signal: controller.signal,
				}).then(
					(media) => {
						controllers.current.delete(id);
						update(id, (u) => ({ id: u.id, name: u.name, bytes: u.bytes, state: "done", media }));
						uploaded.current(media);
					},
					(err: unknown) => {
						controllers.current.delete(id);
						if (err instanceof DOMException && err.name === "AbortError") return;
						update(id, (u) => ({ id: u.id, name: u.name, bytes: u.bytes, state: "error", error: errorMessage(err) }));
					},
				);
			}
			if (started.length > 0) setUploads((prev) => [...started.reverse(), ...prev]);
		},
		[workspaceId, projectId, update],
	);

	const dismiss = useCallback((id: number) => {
		controllers.current.get(id)?.abort();
		controllers.current.delete(id);
		setUploads((prev) => prev.filter((u) => u.id !== id));
	}, []);

	return { uploads, add, dismiss };
}

/** "Add media": picks images and videos to upload. */
export function AddMediaButton({ onFiles }: { onFiles(files: File[]): void }) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<button
				type="button"
				className="site-panel-action"
				title="Add images or videos to public/"
				onClick={() => input.current?.click()}
				data-testid="add-media"
			>
				<PlusIcon size={12} />
				Add media
			</button>
			<input
				ref={input}
				type="file"
				accept={MEDIA_ACCEPT}
				multiple
				hidden
				data-testid="media-input"
				onChange={(e) => {
					const files = [...(e.currentTarget.files ?? [])];
					e.currentTarget.value = "";
					if (files.length > 0) onFiles(files);
				}}
			/>
		</>
	);
}

interface MediaUploadListProps {
	uploads: readonly Upload[];
	/** Shows an uploaded file in the Code view. */
	onOpen(path: string): void;
	/** Puts a prompt to use the file in the agent's composer. */
	onUse(media: MediaFile): void;
	onDismiss(id: number): void;
	/** Floating over the preview (rather than inline in the file tree). */
	floating?: boolean;
}

/** Uploads in progress, failed, or done (with "Use in the site"). */
export function MediaUploadList({ uploads, onOpen, onUse, onDismiss, floating = false }: MediaUploadListProps) {
	const reduce = useReducedMotion();
	return (
		<AnimatePresence initial={false}>
			{uploads.length > 0 && (
				<motion.ul
					key="uploads"
					className={floating ? "site-uploads is-floating" : "site-uploads"}
					aria-label="Uploads"
					data-testid={floating ? "media-uploads-floating" : "media-uploads"}
					initial={{ opacity: 0, y: floating && !reduce ? 6 : 0 }}
					animate={{ opacity: 1, y: 0 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.16, ease: EASE }}
				>
					<AnimatePresence initial={false}>
						{uploads.map((upload) => (
							<motion.li
								key={upload.id}
								className="site-upload site-anim-row"
								data-state={upload.state}
								initial={{ opacity: 0, height: 0 }}
								animate={{ opacity: 1, height: "auto" }}
								exit={{ opacity: 0, height: 0 }}
								transition={{ duration: 0.16, ease: EASE }}
							>
								<UploadRow upload={upload} onOpen={onOpen} onUse={onUse} onDismiss={onDismiss} />
							</motion.li>
						))}
					</AnimatePresence>
				</motion.ul>
			)}
		</AnimatePresence>
	);
}

function UploadRow({ upload, onOpen, onUse, onDismiss }: { upload: Upload } & Omit<MediaUploadListProps, "uploads" | "floating">) {
	const percent = upload.state === "uploading" ? Math.round(upload.progress * 100) : 100;
	return (
		<div className="site-upload-body">
			<div className="site-upload-line">
				{upload.state === "done" ? (
					<button
						type="button"
						className="site-upload-name is-link vm-ellipsis"
						title={`Open ${upload.media.path}`}
						onClick={() => onOpen(upload.media.path)}
					>
						{upload.media.path}
					</button>
				) : (
					<span className="site-upload-name vm-ellipsis" title={upload.name}>
						{upload.name}
					</span>
				)}
				<span className="site-upload-meta">
					{upload.state === "uploading" ? `${percent}%` : upload.state === "done" ? formatBytes(upload.media.bytes) : null}
				</span>
				<button
					type="button"
					className="site-upload-dismiss"
					aria-label={upload.state === "uploading" ? `Cancel uploading ${upload.name}` : `Dismiss ${upload.name}`}
					title={upload.state === "uploading" ? "Cancel" : "Dismiss"}
					onClick={() => onDismiss(upload.id)}
				>
					<CloseIcon size={12} />
				</button>
			</div>
			{upload.state === "uploading" && (
				<div
					className="site-upload-bar"
					role="progressbar"
					aria-label={`Uploading ${upload.name}`}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={percent}
				>
					<span style={{ transform: `scaleX(${upload.progress})` }} />
				</div>
			)}
			{upload.state === "error" && (
				<p className="site-upload-error" role="alert">
					{upload.error}
				</p>
			)}
			{upload.state === "done" && (
				<button type="button" className="site-upload-use" onClick={() => onUse(upload.media)} data-testid="use-media">
					Use in the site
				</button>
			)}
		</div>
	);
}

const hasFiles = (e: DragEvent | ReactDragEvent) => !!e.dataTransfer?.types.includes("Files");

/**
 * A calm overlay over `target` while files are dragged onto it; dropping them adds them to public/. The overlay
 * covers the preview's iframes too, so the drop lands here rather than in the site.
 */
export function MediaDropZone({
	target,
	enabled,
	onFiles,
}: {
	target: RefObject<HTMLElement | null>;
	enabled: boolean;
	onFiles(files: File[]): void;
}) {
	const [over, setOver] = useState(false);

	useEffect(() => {
		if (!enabled) {
			setOver(false);
			return;
		}
		const onDragOver = (e: DragEvent) => {
			const rect = target.current?.getBoundingClientRect();
			if (!rect || !hasFiles(e)) return;
			const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
			setOver(inside);
		};
		const onLeaveWindow = (e: DragEvent) => {
			if (e.relatedTarget === null) setOver(false);
		};
		const onEnd = () => setOver(false);
		window.addEventListener("dragover", onDragOver);
		window.addEventListener("dragleave", onLeaveWindow);
		window.addEventListener("drop", onEnd);
		window.addEventListener("dragend", onEnd);
		return () => {
			window.removeEventListener("dragover", onDragOver);
			window.removeEventListener("dragleave", onLeaveWindow);
			window.removeEventListener("drop", onEnd);
			window.removeEventListener("dragend", onEnd);
		};
	}, [enabled, target]);

	return (
		<AnimatePresence>
			{over && (
				<motion.div
					key="drop"
					className="site-drop"
					data-testid="media-drop"
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0 }}
					transition={{ duration: 0.12, ease: EASE }}
					onDragOver={(e) => {
						if (!hasFiles(e)) return;
						e.preventDefault();
						e.dataTransfer.dropEffect = "copy";
					}}
					onDragLeave={(e) => {
						if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
					}}
					onDrop={(e) => {
						e.preventDefault();
						setOver(false);
						const files = [...e.dataTransfer.files];
						if (files.length > 0) onFiles(files);
					}}
				>
					<p className="site-drop-text">Drop images or videos to add them to public/</p>
				</motion.div>
			)}
		</AnimatePresence>
	);
}
