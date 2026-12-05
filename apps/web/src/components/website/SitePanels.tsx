"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon } from "../ui/icons";
import { ancestors, type FileEntry, type FileWork, type SitePage, summarize } from "./live";
import type { FileMark } from "./useSiteFiles";

/** Routes with dynamic segments ("/blog/[slug]") have no single URL to preview. */
export const isDynamicRoute = (route: string) => route.includes("[");

const EASE = [0.2, 0, 0, 1] as const;

/** Rows that enter or leave a list: height and opacity, with a 6px slide unless motion is reduced. */
function useRowMotion() {
	const reduce = useReducedMotion();
	return {
		initial: { opacity: 0, height: 0, x: reduce ? 0 : -6 },
		animate: { opacity: 1, height: "auto", x: 0 },
		exit: { opacity: 0, height: 0 },
		transition: { duration: 0.16, ease: EASE },
	};
}

interface ProjectPanelProps {
	pages: SitePage[] | null;
	files: FileEntry[] | null;
	route: string;
	onRoute(route: string): void;
}

/** The project at a glance: its pages (click one to preview it), then components, styles and config. */
export function ProjectPanel({ pages, files, route, onRoute }: ProjectPanelProps) {
	const row = useRowMotion();
	const summary = useMemo(() => (files ? summarize(files) : null), [files]);
	const stats = summary
		? [
				{ label: "Components", paths: summary.components },
				{ label: "Styles", paths: summary.styles },
				{ label: "Config", paths: summary.config },
			]
		: [];
	return (
		<section className="site-panel site-pages" aria-labelledby="site-pages-title" data-testid="site-pages">
			<h2 id="site-pages-title" className="site-panel-title">
				Pages
				{pages && pages.length > 0 && <span className="site-panel-count">{pages.length}</span>}
			</h2>
			{pages === null ? (
				<SkeletonRows count={2} />
			) : pages.length === 0 ? (
				<p className="site-panel-note">{"No pages yet. Pages are app/**/page.tsx files."}</p>
			) : (
				<ul className="site-list">
					<AnimatePresence initial={false}>
						{pages.map((page) => {
							const dynamic = isDynamicRoute(page.route);
							return (
								<motion.li key={page.route} className="site-anim-row" {...row}>
									<button
										type="button"
										className="site-row"
										aria-current={page.route === route ? "page" : undefined}
										disabled={dynamic}
										title={dynamic ? `${page.file}: dynamic routes can't be previewed directly` : page.file}
										onClick={() => onRoute(page.route)}
									>
										<span className="site-row-label vm-ellipsis">{page.route}</span>
									</button>
								</motion.li>
							);
						})}
					</AnimatePresence>
				</ul>
			)}
			{summary && (
				<dl className="site-summary" data-testid="site-summary">
					{stats.map(({ label, paths }) => (
						<div
							key={label}
							className="site-summary-item"
							data-summary={label}
							title={paths.length > 0 ? paths.join("\n") : `No ${label.toLowerCase()} yet`}
						>
							<dt>{label}</dt>
							<dd>
								<AnimatePresence mode="popLayout" initial={false}>
									<motion.span
										key={paths.length}
										className="site-summary-count"
										initial={{ opacity: 0, y: 4 }}
										animate={{ opacity: 1, y: 0 }}
										exit={{ opacity: 0, y: -4 }}
										transition={{ duration: 0.16, ease: EASE }}
									>
										{paths.length}
									</motion.span>
								</AnimatePresence>
							</dd>
						</div>
					))}
				</dl>
			)}
		</section>
	);
}

/** Placeholder rows while the project is read (static: no shimmer). */
function SkeletonRows({ count }: { count: number }) {
	return (
		<div className="site-skeleton" role="status" aria-busy="true" aria-label="Loading">
			{Array.from({ length: count }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders, never reordered.
				<span key={i} className="site-skeleton-row" style={{ width: `${72 - i * 14}%` }} />
			))}
		</div>
	);
}

interface TreeNode {
	name: string;
	/** Folder path, or the file's path. */
	path: string;
	file: FileEntry | null;
	children: TreeNode[];
}

/** Folders first, then files, each alphabetical. */
function buildTree(files: FileEntry[]): TreeNode[] {
	const root: TreeNode = { name: "", path: "", file: null, children: [] };
	for (const file of files) {
		const parts = file.path.split("/");
		let node = root;
		parts.forEach((part, i) => {
			const isFile = i === parts.length - 1;
			const path = parts.slice(0, i + 1).join("/");
			let child = node.children.find((c) => c.name === part && (c.file !== null) === isFile);
			if (!child) {
				child = { name: part, path, file: isFile ? file : null, children: [] };
				node.children.push(child);
			}
			node = child;
		});
	}
	const sort = (nodes: TreeNode[]) => {
		nodes.sort((a, b) => Number(a.file !== null) - Number(b.file !== null) || a.name.localeCompare(b.name));
		for (const n of nodes) sort(n.children);
	};
	sort(root.children);
	return root.children;
}

interface FilesPanelProps {
	files: FileEntry[] | null;
	error: string | null;
	openPath: string | null;
	/** Files that just appeared or changed. */
	marks: ReadonlyMap<string, FileMark>;
	/** Files an agent tool is working on. */
	working: ReadonlyMap<string, FileWork>;
	onOpen(path: string): void;
	onRetry(): void;
}

/**
 * The project's files as a tree, kept current live: new files slide in (their folders open), removed ones fade out,
 * changed ones get a dot that fades, and a file the agent works on shows it (scrolled into view).
 */
export function FilesPanel({ files, error, openPath, marks, working, onOpen, onRetry }: FilesPanelProps) {
	const row = useRowMotion();
	const reduce = useReducedMotion();
	const tree = useMemo(() => (files ? buildTree(files) : null), [files]);
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set(["public"]));
	const listRef = useRef<HTMLUListElement>(null);

	// New files and files the agent works on: open their folders.
	const reveal = useMemo(
		() => [...[...marks].filter(([, m]) => m.kind === "added").map(([p]) => p), ...working.keys()].sort().join("\n"),
		[marks, working],
	);
	useEffect(() => {
		if (!reveal) return;
		const folders = reveal.split("\n").flatMap(ancestors);
		setCollapsed((prev) => {
			if (!folders.some((f) => prev.has(f))) return prev;
			const next = new Set(prev);
			for (const f of folders) next.delete(f);
			return next;
		});
	}, [reveal]);

	// The file the agent works on: scroll it into view once its row is there.
	const workingKey = [...working.keys()].join("\n");
	useEffect(() => {
		const path = workingKey.split("\n").at(-1);
		if (!path) return;
		const timer = window.setTimeout(() => {
			const el = listRef.current?.querySelector(`[data-path="${CSS.escape(path)}"]`);
			el?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
		}, 200);
		return () => window.clearTimeout(timer);
	}, [workingKey, reduce]);

	const toggle = (path: string) =>
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (!next.delete(path)) next.add(path);
			return next;
		});

	const renderNodes = (nodes: TreeNode[], depth: number) =>
		nodes.map((node) => {
			const indent = { paddingLeft: 8 + depth * 12 };
			if (!node.file) {
				const open = !collapsed.has(node.path);
				return (
					<motion.li key={`d:${node.path}`} className="site-anim-row" {...row}>
						<button type="button" className="site-row is-folder" style={indent} aria-expanded={open} onClick={() => toggle(node.path)}>
							<ChevronDownIcon size={12} className="site-row-chevron" />
							<span className="site-row-label vm-ellipsis">{node.name}</span>
						</button>
						<AnimatePresence initial={false}>
							{open && (
								<motion.ul key="children" className="site-list site-anim-row" {...row} initial={{ opacity: 0, height: 0 }}>
									<AnimatePresence initial={false}>{renderNodes(node.children, depth + 1)}</AnimatePresence>
								</motion.ul>
							)}
						</AnimatePresence>
					</motion.li>
				);
			}
			const { text } = node.file;
			const mark = marks.get(node.path);
			const work = working.get(node.path);
			return (
				<motion.li key={`f:${node.path}`} className="site-anim-row" {...row}>
					<button
						type="button"
						className="site-row is-file"
						style={indent}
						aria-current={node.path === openPath ? "true" : undefined}
						disabled={!text}
						title={text ? node.path : `${node.path}: not a text file`}
						data-path={node.path}
						data-working={work}
						data-mark={mark?.kind}
						onClick={() => onOpen(node.path)}
					>
						<span className="site-row-label vm-ellipsis">{node.name}</span>
						<span className="site-row-end">
							<AnimatePresence initial={false}>
								{work ? (
									<motion.span
										key="work"
										className="site-row-work"
										initial={{ opacity: 0 }}
										animate={{ opacity: 1 }}
										exit={{ opacity: 0 }}
										transition={{ duration: 0.16 }}
									>
										{work}
									</motion.span>
								) : (
									mark && <span key={`mark-${mark.seq}`} className="site-row-dot" title={mark.kind === "added" ? "New" : "Changed"} />
								)}
							</AnimatePresence>
						</span>
						{work && <span className="site-row-progress" style={{ left: indent.paddingLeft + 16 }} aria-hidden="true" />}
					</button>
				</motion.li>
			);
		});

	const fileCount = files?.length ?? 0;
	const changed = [...marks.keys()].filter((p) => files?.some((f) => f.path === p)).length;
	return (
		<section className="site-panel site-files" aria-labelledby="site-files-title" data-testid="site-files">
			<h2 id="site-files-title" className="site-panel-title">
				Files
				{files && fileCount > 0 && <span className="site-panel-count">{fileCount}</span>}
				<AnimatePresence>
					{changed > 0 && (
						<motion.span
							key="changed"
							className="site-panel-meta"
							initial={{ opacity: 0 }}
							animate={{ opacity: 1 }}
							exit={{ opacity: 0 }}
							transition={{ duration: 0.16 }}
						>
							{changed} changed
						</motion.span>
					)}
				</AnimatePresence>
			</h2>
			{tree === null ? (
				error ? (
					<p className="site-panel-note is-error" role="alert">
						Couldn&apos;t read the project. {error}{" "}
						<button type="button" className="vm-link-btn" onClick={onRetry}>
							Retry
						</button>
					</p>
				) : (
					<SkeletonRows count={6} />
				)
			) : tree.length === 0 ? (
				<p className="site-panel-note">This project has no files.</p>
			) : (
				<ul ref={listRef} className="site-list site-tree">
					<AnimatePresence initial={false}>{renderNodes(tree, 0)}</AnimatePresence>
				</ul>
			)}
		</section>
	);
}
