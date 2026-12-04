"use client";

import type { FileList, PageList } from "@design-studio/workspace";
import { useMemo, useState } from "react";
import { ChevronDownIcon } from "../ui/icons";

type FileEntry = FileList["files"][number];
type SitePage = PageList["pages"][number];

/** Routes with dynamic segments ("/blog/[slug]") have no single URL to preview. */
export const isDynamicRoute = (route: string) => route.includes("[");

interface PagesPanelProps {
	pages: SitePage[] | null;
	route: string;
	onRoute(route: string): void;
}

/** The site's routes (app/**\/page.tsx); clicking one shows it in the preview. */
export function PagesPanel({ pages, route, onRoute }: PagesPanelProps) {
	return (
		<section className="site-panel site-pages" aria-labelledby="site-pages-title" data-testid="site-pages">
			<h2 id="site-pages-title" className="site-panel-title">
				Pages
			</h2>
			{pages === null ? (
				<p className="site-panel-note">Loading…</p>
			) : pages.length === 0 ? (
				<p className="site-panel-note">{"No pages yet. Pages are app/**/page.tsx files."}</p>
			) : (
				<ul className="site-list">
					{pages.map((page) => {
						const dynamic = isDynamicRoute(page.route);
						return (
							<li key={page.route}>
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
							</li>
						);
					})}
				</ul>
			)}
		</section>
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
	openPath: string | null;
	onOpen(path: string): void;
}

/** The project's files as a tree; text files open in the code panel. */
export function FilesPanel({ files, openPath, onOpen }: FilesPanelProps) {
	const tree = useMemo(() => (files ? buildTree(files) : null), [files]);
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set(["public"]));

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
					<li key={`d:${node.path}`}>
						<button type="button" className="site-row is-folder" style={indent} aria-expanded={open} onClick={() => toggle(node.path)}>
							<ChevronDownIcon size={12} className="site-row-chevron" />
							<span className="site-row-label vm-ellipsis">{node.name}</span>
						</button>
						{open && <ul className="site-list">{renderNodes(node.children, depth + 1)}</ul>}
					</li>
				);
			}
			const { text } = node.file;
			return (
				<li key={`f:${node.path}`}>
					<button
						type="button"
						className="site-row is-file"
						style={indent}
						aria-current={node.path === openPath ? "true" : undefined}
						disabled={!text}
						title={text ? node.path : `${node.path}: not a text file`}
						data-path={node.path}
						onClick={() => onOpen(node.path)}
					>
						<span className="site-row-label vm-ellipsis">{node.name}</span>
					</button>
				</li>
			);
		});

	return (
		<section className="site-panel site-files" aria-labelledby="site-files-title" data-testid="site-files">
			<h2 id="site-files-title" className="site-panel-title">
				Files
			</h2>
			{tree === null ? (
				<p className="site-panel-note">Loading…</p>
			) : tree.length === 0 ? (
				<p className="site-panel-note">This project has no files.</p>
			) : (
				<ul className="site-list site-tree">{renderNodes(tree, 0)}</ul>
			)}
		</section>
	);
}
