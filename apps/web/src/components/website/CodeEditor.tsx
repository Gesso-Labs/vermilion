"use client";

import type { Editor } from "codemirror";
import { type PointerEvent as ReactPointerEvent, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ApiRequestError, readFile, writeFile } from "@/lib/api";
import { CloseIcon } from "../ui/icons";
import { errorMessage } from "../workspace/WorkspaceContext";
import { modeFor } from "./languages";

export interface CodeDockHandle {
	/** Saves pending edits now (e.g. before leaving the page). */
	flush(): Promise<void>;
	/** Re-reads the open file from disk (after an agent run), unless it has edits that aren't saved yet. */
	reloadIfClean(): Promise<void>;
}

interface CodeDockProps {
	ref: Ref<CodeDockHandle>;
	workspaceId: string;
	projectId: string;
	/** The file to edit; null: none chosen yet. */
	path: string | null;
	open: boolean;
	height: number;
	onResize(height: number): void;
	onClose(): void;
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
	| { kind: "unavailable"; message: string };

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
export const MIN_CODE_HEIGHT = 120;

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
 * The website editor's code panel: one project file in CodeMirror 5. Edits save to disk after a short pause
 * (optimistic concurrency with `baseUpdatedAt`); when the file changed on disk meanwhile (the agent, another editor)
 * the user chooses which version to keep. The project's dev server hot-reloads the preview.
 */
export function CodeDock({ ref, workspaceId, projectId, path, open, height, onResize, onClose }: CodeDockProps) {
	const hostRef = useRef<HTMLDivElement>(null);
	const [cm, setCm] = useState<Editor | null>(null);
	const [status, setStatus] = useState<Status>({ kind: "idle" });
	const file = useRef<OpenFile | null>(null);
	const timer = useRef<number | undefined>(undefined);
	const saving = useRef<Promise<void> | null>(null);
	/** Bumped per load, so a slow read of a file the user already left is dropped. */
	const loadSeq = useRef(0);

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
		[cm, workspaceId, projectId],
	);

	useImperativeHandle(
		ref,
		() => ({
			flush: () => save(),
			async reloadIfClean() {
				const f = file.current;
				if (!f || f.blocked || saving.current || dirty()) return;
				await load(f.path, true);
			},
		}),
		[save, load, dirty],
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

	// Another file: save this one first, then open it.
	useEffect(() => {
		if (!cm) return;
		if (!path) {
			setStatus({ kind: "idle" });
			return;
		}
		void save().then(() => load(path, false));
	}, [cm, path, save, load]);

	// A hidden CodeMirror measures nothing: refresh it when shown or resized.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `height` is the trigger, not an input.
	useEffect(() => {
		if (open && cm) cm.refresh();
	}, [open, cm, height]);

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

	const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
		const handle = e.currentTarget;
		handle.setPointerCapture(e.pointerId);
		const y0 = e.clientY;
		const h0 = height;
		const move = (ev: PointerEvent) => onResize(Math.max(MIN_CODE_HEIGHT, Math.min(window.innerHeight - 220, h0 + y0 - ev.clientY)));
		const up = () => {
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", up);
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", up);
	};

	const failed = status.kind === "error" || status.kind === "conflict";
	return (
		<section className="site-code" style={{ height }} hidden={!open} aria-label="Code" data-testid="code-dock">
			<div className="dock-resizer" onPointerDown={startResize} />
			<header className="dock-head site-code-head">
				<span className="dock-title">Code</span>
				<span className="site-code-path vm-ellipsis" title={path ?? undefined}>
					{path ?? "No file open"}
				</span>
				<span className={failed ? "code-status error" : "code-status"} role="status" data-testid="code-status" data-state={status.kind}>
					{statusText(status)}
				</span>
				<button type="button" className="icon-btn" title="Hide code" aria-label="Hide code" onClick={onClose}>
					<CloseIcon size={15} />
				</button>
			</header>
			{status.kind === "conflict" && (
				<div className="site-code-conflict" role="alert">
					<span className="site-code-conflict-text">This file changed on disk after you opened it, maybe by the agent.</span>
					<button type="button" className="btn small" onClick={keepDisk}>
						Use the disk version
					</button>
					<button type="button" className="btn small" onClick={() => void keepMine()}>
						Keep mine
					</button>
				</div>
			)}
			<div className="dock-body site-code-body" ref={hostRef}>
				{(status.kind === "idle" || status.kind === "unavailable") && (
					<p className="site-code-empty">{status.kind === "idle" ? "Choose a file in the Files panel to edit it." : status.message}</p>
				)}
			</div>
		</section>
	);
}
