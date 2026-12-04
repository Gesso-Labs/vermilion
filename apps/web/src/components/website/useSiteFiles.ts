"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listFiles, listPages } from "@/lib/api";
import { errorMessage } from "../workspace/WorkspaceContext";
import { applyFilesEvent, type FileEntry, type FilesEvent, type SitePage } from "./live";

/** A file that just appeared or changed: the tree marks it for a few seconds. */
export interface FileMark {
	kind: "added" | "changed";
	/** Bumped per change, so a second change restarts the mark's fade. */
	seq: number;
}

/** How long a changed file keeps its mark (the CSS fade runs within it). */
const MARK_MS = 4000;
/** New files get their real size and type from the server after changes settle. */
const RECONCILE_MS = 400;

export interface SiteFiles {
	files: FileEntry[] | null;
	pages: SitePage[] | null;
	/** Why the project couldn't be read (null when it could). */
	error: string | null;
	marks: ReadonlyMap<string, FileMark>;
	/** Re-reads pages and files from the server. */
	refresh(): Promise<void>;
	applyFiles(event: FilesEvent): void;
	setPages(pages: SitePage[]): void;
}

/**
 * The project's pages and files: read once, then kept current by live `files` and `pages` events. Only new files make
 * it re-read the list (once changes settle), for their size and whether they're text.
 */
export function useSiteFiles(workspaceId: string, projectId: string): SiteFiles {
	const [files, setFiles] = useState<FileEntry[] | null>(null);
	const [pages, setPages] = useState<SitePage[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [marks, setMarks] = useState<ReadonlyMap<string, FileMark>>(() => new Map());
	const markTimers = useRef(new Map<string, number>());
	const reconcileTimer = useRef<number | undefined>(undefined);
	const seq = useRef(0);

	const refresh = useCallback(async () => {
		try {
			const [nextPages, nextFiles] = await Promise.all([listPages(workspaceId, projectId), listFiles(workspaceId, projectId)]);
			setPages(nextPages);
			setFiles(nextFiles);
			setError(null);
		} catch (err) {
			setError(errorMessage(err));
		}
	}, [workspaceId, projectId]);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	useEffect(() => {
		const timers = markTimers.current;
		return () => {
			for (const timer of timers.values()) window.clearTimeout(timer);
			window.clearTimeout(reconcileTimer.current);
		};
	}, []);

	const applyFiles = useCallback(
		(event: FilesEvent) => {
			setFiles((current) => (current ? applyFilesEvent(current, event) : current));
			const touched: [string, FileMark["kind"]][] = [
				...event.added.map((p): [string, FileMark["kind"]] => [p, "added"]),
				...event.changed.map((p): [string, FileMark["kind"]] => [p, "changed"]),
			];
			setMarks((prev) => {
				const next = new Map(prev);
				for (const path of event.removed) next.delete(path);
				for (const [path, kind] of touched) next.set(path, { kind, seq: ++seq.current });
				return next;
			});
			const timers = markTimers.current;
			for (const [path] of touched) {
				window.clearTimeout(timers.get(path));
				timers.set(
					path,
					window.setTimeout(() => {
						timers.delete(path);
						setMarks((prev) => {
							if (!prev.has(path)) return prev;
							const next = new Map(prev);
							next.delete(path);
							return next;
						});
					}, MARK_MS),
				);
			}
			if (event.added.length > 0) {
				window.clearTimeout(reconcileTimer.current);
				reconcileTimer.current = window.setTimeout(() => {
					listFiles(workspaceId, projectId).then(setFiles, () => {
						// The provisional rows stay; the next change or reconnect re-reads the list.
					});
				}, RECONCILE_MS);
			}
		},
		[workspaceId, projectId],
	);

	return { files, pages, error, marks, refresh, applyFiles, setPages };
}
