"use client";

import type { Editor, LineHandle } from "codemirror";
import { AnimatePresence, motion } from "motion/react";
import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ApiRequestError, rawFileUrl, readFile, writeFile } from "@/lib/api";
import { errorMessage } from "../workspace/WorkspaceContext";
import { modeFor } from "./languages";
import { changedLines } from "./live";
import { MediaViewer } from "./MediaViewer";
import { type MediaKind, mediaKindOf } from "./media";

export interface CodeEditorHandle {
	/** Saves pending edits now (e.g. before leaving the page). */
	flush(): Promise<void>;
	/**
	 * The file at `path` changed on disk (or was removed). The open file follows it when it has no local edits (cursor
	 * and scroll kept, changed lines highlighted); with local edits the user picks a version.
	 */
	diskChanged(path: string): Promise<void>;
	/** Shows `line` (1-based) of `path` once that file is open in the panel. */
	reveal(path: string, line: number | null): void;
}

interface CodeEditorProps {
	ref: Ref<CodeEditorHandle>;
	workspaceId: string;
	projectId: string;
	/** The file to edit (or, for an image or video, to show); null: none chosen yet. */
	path: string | null;
	/** The open file's size on disk, when known (shown for images and videos). */
	bytes: number | null;
	/** The Code view is showing (CodeMirror measures itself again when it is shown). */
	active: boolean;
}

type Status =
	| { kind: "idle" }
	| { kind: "loading" }
	/** Opened, not edited yet. */
	| { kind: "clean" }
	| { kind: "saved" }
	| { kind: "saving" }
	| { kind: "error"; message: string }
	| { kind: "conflict" }
	| { kind: "unavailable"; message: string }
	/** An image or video, shown instead of the editor; `version` reloads it after it changed on disk. */
	| { kind: "media"; path: string; media: MediaKind; version: number };

/** The open file as this tab last saw it on disk. */
interface OpenFile {
	path: string;
	/** `updatedAt` of the disk version the editor is based on (null: the file doesn't exist on disk). */
	base: string | null;
	/** The content on disk at `base`. */
	saved: string;
	/** Autosave paused: the disk changed underneath (conflict) until the user picks a version. */
	blocked: boolean;
	/** The CodeMirror instance showing it: only its text may be saved as this file (a remounted editor starts empty). */
	editor: Editor;
}

const SAVE_DELAY = 600;
/** How long changed or revealed lines stay highlighted. */
const FLASH_MS = 1600;

/** Replaces the editor's text without an undo step, keeping the cursor and scroll position where possible. */
function replaceText(cm: Editor, text: string, keepView: boolean) {
	const cursor = cm.getCursor();
	const { left, top } = cm.getScrollInfo();
	cm.setValue(text);
	cm.clearHistory();
	if (keepView) {
		cm.setCursor(cursor);
		cm.scrollTo(left, top);
	}
}

/** Highlights lines `from`..`to` (0-based) for a moment. */
function flashLines(cm: Editor, from: number, to: number) {
	const last = Math.min(to, from + 200, cm.lineCount() - 1);
	const handles: LineHandle[] = [];
	for (let line = Math.max(0, from); line <= last; line++) handles.push(cm.addLineClass(line, "background", "site-code-flash"));
	window.setTimeout(() => {
		for (const handle of handles) cm.removeLineClass(handle, "background", "site-code-flash");
	}, FLASH_MS);
}

function statusText(status: Status): string {
	switch (status.kind) {
		case "loading":
			return "Opening…";
		case "saving":
			return "Saving…";
		case "saved":
			return "Saved to disk";
		case "error":
			return `Couldn't save. ${status.message}`;
		case "conflict":
			return "Changed on disk";
		default:
			return "";
	}
}

/**
 * The Code view's editor: one project file in CodeMirror 5. Edits save to disk after a short pause
 * (optimistic concurrency with `baseUpdatedAt`); when the file changed on disk meanwhile (the agent, another editor)
 * the user chooses which version to keep. The project's dev server hot-reloads the preview.
 */
export function CodeEditor({ ref, workspaceId, projectId, path, bytes, active }: CodeEditorProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const [cm, setCm] = useState<Editor | null>(null);
	const [status, setStatus] = useState<Status>({ kind: "idle" });
	const file = useRef<OpenFile | null>(null);
	const timer = useRef<number | undefined>(undefined);
	const saving = useRef<Promise<void> | null>(null);
	/** Bumped per load, so a slow read of a file the user already left is dropped. */
	const loadSeq = useRef(0);
	/** A line to show once its file is open (from the compile error's link). */
	const pendingReveal = useRef<{ path: string; line: number } | null>(null);

	const applyReveal = useCallback(() => {
		const target = pendingReveal.current;
		const f = file.current;
		if (!cm || !target || f?.path !== target.path || f.editor !== cm) return;
		pendingReveal.current = null;
		const line = Math.min(Math.max(0, target.line - 1), cm.lineCount() - 1);
		cm.setCursor({ line, ch: 0 });
		cm.scrollIntoView({ line, ch: 0 }, 80);
		flashLines(cm, line, line);
		cm.focus();
	}, [cm]);

	const dirty = useCallback(() => !!cm && file.current?.editor === cm && cm.getValue() !== file.current.saved, [cm]);

	/** `force`: write even when the text matches the disk version this tab knows (keeping it over a newer one). */
	const save = useCallback(
		async (force = false): Promise<void> => {
			window.clearTimeout(timer.current);
			if (saving.current) await saving.current;
			const f = file.current;
			if (!cm || !f || f.blocked || f.editor !== cm) return;
			const content = cm.getValue();
			if (content === f.saved && !force) return;
			const run = (async () => {
				setStatus({ kind: "saving" });
				try {
					const written = await writeFile(workspaceId, projectId, { path: f.path, content, baseUpdatedAt: f.base });
					f.base = written.updatedAt;
					f.saved = content;
					if (file.current === f) setStatus({ kind: "saved" });
				} catch (err) {
					if (file.current !== f) return;
					if (err instanceof ApiRequestError && err.code === "conflict") {
						f.blocked = true;
						setStatus({ kind: "conflict" });
					} else {
						setStatus({ kind: "error", message: errorMessage(err) });
					}
				}
			})();
			saving.current = run;
			await run;
			saving.current = null;
			// Typed on while saving: save that too.
			if (file.current === f && !f.blocked && cm.getValue() !== f.saved) timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
		},
		[cm, workspaceId, projectId],
	);

	/** Opens `target` from disk; `keepView`: the same file again (after an agent run), keeping cursor and scroll. */
	const load = useCallback(
		async (target: string, keepView: boolean) => {
			if (!cm) return;
			const seq = ++loadSeq.current;
			if (!keepView) setStatus({ kind: "loading" });
			try {
				const content = await readFile(workspaceId, projectId, target);
				if (seq !== loadSeq.current) return;
				file.current = { path: target, base: content.updatedAt, saved: content.content, blocked: false, editor: cm };
				if (!keepView) cm.setOption("mode", modeFor(target));
				if (cm.getValue() !== content.content) replaceText(cm, content.content, keepView);
				cm.setOption("readOnly", false);
				if (!keepView) setStatus({ kind: "clean" });
				applyReveal();
			} catch (err) {
				if (seq !== loadSeq.current) return;
				file.current = null;
				cm.setOption("readOnly", "nocursor");
				replaceText(cm, "", false);
				const message =
					err instanceof ApiRequestError && err.code === "not_found"
						? "This file no longer exists."
						: err instanceof ApiRequestError && err.code === "too_large"
							? "This file is too large to edit here."
							: `Couldn't open this file. ${errorMessage(err)}`;
				setStatus({ kind: "unavailable", message });
			}
		},
		[cm, workspaceId, projectId, applyReveal],
	);

	const diskChanged = useCallback(
		async (path: string) => {
			if (mediaKindOf(path)) {
				setStatus((s) => (s.kind === "media" && s.path === path ? { ...s, version: s.version + 1 } : s));
				return;
			}
			if (saving.current) await saving.current;
			const f = file.current;
			if (!cm || !f || f.path !== path || f.editor !== cm || f.blocked) return;
			const seq = loadSeq.current;
			let disk: { content: string; updatedAt: string } | null;
			try {
				disk = await readFile(workspaceId, projectId, path);
			} catch (err) {
				if (!(err instanceof ApiRequestError && err.code === "not_found")) return; // the next change tries again
				disk = null;
			}
			if (saving.current) await saving.current;
			if (file.current !== f || seq !== loadSeq.current || f.blocked) return;
			const mine = cm.getValue();
			if (disk && (disk.updatedAt === f.base || disk.content === mine)) {
				// This tab's own save, or the same text: nothing to show.
				f.base = disk.updatedAt;
				f.saved = disk.content;
				return;
			}
			if (mine !== f.saved) {
				// Local edits that aren't on disk: don't overwrite them, ask.
				window.clearTimeout(timer.current);
				f.blocked = true;
				setStatus({ kind: "conflict" });
				return;
			}
			if (!disk) {
				await load(path, false);
				return;
			}
			const range = changedLines(mine, disk.content);
			f.base = disk.updatedAt;
			f.saved = disk.content;
			replaceText(cm, disk.content, true);
			if (range) flashLines(cm, range.from, range.to);
			setStatus({ kind: "clean" });
		},
		[cm, workspaceId, projectId, load],
	);

	useImperativeHandle(
		ref,
		() => ({
			flush: () => save(),
			diskChanged,
			reveal(path, line) {
				pendingReveal.current = { path, line: line ?? 1 };
				applyReveal();
			},
		}),
		[save, diskChanged, applyReveal],
	);

	// CodeMirror touches `window` when its module loads, so this server-rendered component can't import it
	// statically: load it in the browser only.
	useEffect(() => {
		let editor: Editor | null = null;
		let cancelled = false;
		void import("./codemirror").then(({ default: CodeMirror }) => {
			const host = hostRef.current;
			if (cancelled || !host) return;
			editor = CodeMirror(host, {
				value: "",
				mode: "text/plain",
				theme: "material-darker",
				lineNumbers: true,
				lineWrapping: false,
				tabSize: 2,
				indentUnit: 2,
				indentWithTabs: false,
				readOnly: "nocursor",
				autoCloseBrackets: true,
				matchBrackets: true,
				styleActiveLine: true,
				extraKeys: { Tab: "insertSoftTab" },
			});
			setCm(editor);
		});
		return () => {
			cancelled = true;
			if (!editor) return;
			// Unmount (or a dev hot reload): write edits that are still pending, then forget the file.
			const f = file.current;
			window.clearTimeout(timer.current);
			if (f && f.editor === editor && !f.blocked && editor.getValue() !== f.saved) {
				void writeFile(workspaceId, projectId, { path: f.path, content: editor.getValue(), baseUpdatedAt: f.base }).catch(() => {});
			}
			file.current = null;
			editor.getWrapperElement().remove();
		};
	}, [workspaceId, projectId]);

	// Edits: save after a pause; Ctrl+S saves now.
	useEffect(() => {
		if (!cm) return;
		const onChange = (_: Editor, change: { origin?: string }) => {
			if (change.origin === "setValue") return;
			const f = file.current;
			if (!f || f.blocked) return;
			setStatus({ kind: "saving" });
			window.clearTimeout(timer.current);
			timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
		};
		const onKeyDown = (_: Editor, e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === "KeyS") {
				e.preventDefault();
				void save();
			}
		};
		cm.on("change", onChange);
		cm.on("keydown", onKeyDown);
		return () => {
			cm.off("change", onChange);
			cm.off("keydown", onKeyDown);
		};
	}, [cm, save]);

	// Another file: save this one first, then open it (an image or video shows in the viewer instead).
	useEffect(() => {
		if (!cm) return;
		if (!path) {
			setStatus({ kind: "idle" });
			return;
		}
		const media = mediaKindOf(path);
		void save().then(() => {
			if (!media) return load(path, false);
			loadSeq.current++;
			file.current = null;
			cm.setOption("readOnly", "nocursor");
			replaceText(cm, "", false);
			setStatus({ kind: "media", path, media, version: 0 });
		});
	}, [cm, path, save, load]);

	// Shown again: let CodeMirror measure itself (the window may have been resized meanwhile).
	useEffect(() => {
		if (active && cm) cm.refresh();
	}, [active, cm]);

	// Edits not on disk yet when the tab closes: save them and ask the browser to wait.
	useEffect(() => {
		const onBeforeUnload = (e: BeforeUnloadEvent) => {
			if (!dirty() && !saving.current) return;
			void save();
			e.preventDefault();
		};
		window.addEventListener("beforeunload", onBeforeUnload);
		return () => window.removeEventListener("beforeunload", onBeforeUnload);
	}, [dirty, save]);

	const keepDisk = () => {
		if (file.current) void load(file.current.path, false);
	};
	const keepMine = async () => {
		const f = file.current;
		if (!f) return;
		try {
			f.base = (await readFile(workspaceId, projectId, f.path)).updatedAt;
		} catch (err) {
			if (!(err instanceof ApiRequestError && err.code === "not_found")) {
				setStatus({ kind: "error", message: errorMessage(err) });
				return;
			}
			f.base = null;
		}
		f.blocked = false;
		await save(true);
	};

	const failed = status.kind === "error" || status.kind === "conflict";
	return (
		<section className="site-code" aria-label="Code editor" data-testid="code-editor">
			<header className="site-code-head">
				<nav className="site-crumbs" aria-label="Open file" data-testid="code-path" title={path ?? undefined}>
					{path ? (
						path.split("/").map((part, i, parts) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a path's segments, in order.
							<span key={i} className={i === parts.length - 1 ? "site-crumb is-file" : "site-crumb"}>
								{part}
							</span>
						))
					) : (
						<span className="site-crumb">No file open</span>
					)}
				</nav>
				<span className={failed ? "code-status error" : "code-status"} role="status" data-testid="code-status" data-state={status.kind}>
					{statusText(status)}
				</span>
			</header>
			<AnimatePresence initial={false}>
				{status.kind === "conflict" && (
					<motion.div
						key="conflict"
						className="site-code-conflict-wrap"
						initial={{ opacity: 0, height: 0 }}
						animate={{ opacity: 1, height: "auto" }}
						exit={{ opacity: 0, height: 0 }}
						transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
					>
						<div className="site-code-conflict" role="alert" data-testid="code-conflict">
							<span className="site-code-conflict-text">
								This file changed on disk. <span className="site-code-conflict-hint">Your edits aren&apos;t saved yet.</span>
							</span>
							<button type="button" className="btn small" onClick={() => void keepMine()}>
								Keep mine
							</button>
							<button type="button" className="btn small" onClick={keepDisk}>
								Use the disk version
							</button>
						</div>
					</motion.div>
				)}
			</AnimatePresence>
			<div className="dock-body site-code-body" ref={hostRef}>
				{(status.kind === "idle" || status.kind === "unavailable") && (
					<p className="site-code-empty">{status.kind === "idle" ? "Choose a file in the tree to edit it." : status.message}</p>
				)}
				{status.kind === "media" && status.path === path && (
					<MediaViewer
						key={`${path}#${status.version}`}
						src={`${rawFileUrl(workspaceId, projectId, path)}${status.version > 0 ? `&v=${status.version}` : ""}`}
						kind={status.media}
						path={path}
						bytes={bytes}
					/>
				)}
			</div>
		</section>
	);
}
