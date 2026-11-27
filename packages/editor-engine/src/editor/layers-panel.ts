/* Design Studio: layers panel (tree, select, rename, hide, lock, drag-and-drop reordering and re-parenting). */
import { type Layer, S } from "../engine/core";
import type { MovePosition } from "../engine/model";

declare module "../engine/core" {
	interface Studio {
		initLayersPanel(): void;
		/** Starts inline renaming of a layer's row in the layers panel. */
		renameLayer(el: Layer): void;
	}
}

let tree: HTMLElement;
let renaming = false;
let dragIds: string[] | null = null;
let lastClicked: Layer | null = null;
let lastSelKey = "";

const ICON_FOR: Record<string, string> = {
	rect: "rect",
	ellipse: "ellipse",
	line: "line",
	text: "text",
	image: "image",
	vector: "shapes",
	group: "group",
	html: "html",
};

function render() {
	if (renaming) return;
	const rows: HTMLLIElement[] = [];
	const walk = (container: HTMLElement, depth: number) => {
		for (const el of S.layerChildren(container).reverse()) {
			rows.push(row(el, depth));
			if (S.isGroup(el) && !S.collapsed.has(el.id)) walk(el, depth + 1);
		}
	};
	walk(S.artboard, 0);
	tree.replaceChildren(
		...(rows.length ? rows : [S.h("li", { class: "empty" }, "No layers yet. Pick a tool in the top bar and draw on the artboard.")]),
	);

	const sel = S.getSelection();
	const key = sel.map((e) => e.id).join(",");
	if (key !== lastSelKey) {
		lastSelKey = key;
		tree.querySelector(".layer-row.selected")?.scrollIntoView({ block: "nearest" });
	}
}

function row(el: Layer, depth: number) {
	const sel = S.getSelection();
	const type = S.typeOf(el);
	const group = type === "group";
	const collapsed = S.collapsed.has(el.id);
	const locked = el.hasAttribute("data-locked");

	const li = S.h("li", {
		class: `layer-row${sel.includes(el) ? " selected" : ""}${el.hidden ? " is-hidden" : ""}${locked ? " is-locked" : ""}`,
		draggable: "true",
		dataset: { id: el.id },
		style: { paddingLeft: `${6 + depth * 14}px` },
	});

	const caret = group
		? S.h(
				"button",
				{
					class: "caret",
					title: collapsed ? "Expand" : "Collapse",
					onclick: (e: MouseEvent) => {
						e.stopPropagation();
						if (collapsed) S.collapsed.delete(el.id);
						else S.collapsed.add(el.id);
						render();
					},
				},
				S.icon(collapsed ? "chevronRight" : "chevronDown", 12),
			)
		: S.h("span", { class: "caret-spacer" });

	const name = S.h("span", { class: "layer-name", title: "Double-click to rename" }, S.nameOf(el));
	name.addEventListener("dblclick", (e) => {
		e.stopPropagation();
		startRename(name, el);
	});

	const lockBtn = S.h(
		"button",
		{
			class: `row-btn${locked ? " on" : ""}`,
			title: S.tip(locked ? "Unlock" : "Lock", "toggle-lock"),
			onclick: (e: MouseEvent) => {
				e.stopPropagation();
				el.toggleAttribute("data-locked");
				S.commit();
			},
		},
		S.icon(locked ? "lock" : "unlock", 14),
	);

	const eyeBtn = S.h(
		"button",
		{
			class: `row-btn${el.hidden ? " on" : ""}`,
			title: S.tip(el.hidden ? "Show" : "Hide", "toggle-hide"),
			onclick: (e: MouseEvent) => {
				e.stopPropagation();
				el.hidden = !el.hidden;
				S.commit();
			},
		},
		S.icon(el.hidden ? "eyeOff" : "eye", 14),
	);

	li.append(caret, S.h("span", { class: "type-icon" }, S.icon(ICON_FOR[type] || "html", 14)), name, lockBtn, eyeBtn);

	li.addEventListener("click", (e) => onRowClick(e, el));
	li.addEventListener("mouseenter", () => {
		S.hover = el;
		S.invalidate("overlay");
	});
	li.addEventListener("mouseleave", () => {
		if (S.hover === el) {
			S.hover = null;
			S.invalidate("overlay");
		}
	});
	li.addEventListener("contextmenu", (e) => {
		e.preventDefault();
		if (!S.getSelection().includes(el)) S.setSelection([el]);
		S.showContextMenu(e.clientX, e.clientY);
	});

	li.addEventListener("dragstart", (e) => {
		const current = S.getSelection();
		dragIds = current.includes(el) ? S.topmostOnly(current).map((s) => s.id) : [el.id];
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = "move";
			e.dataTransfer.setData("text/plain", dragIds.join(","));
		}
		li.classList.add("dragging");
	});
	li.addEventListener("dragend", () => {
		dragIds = null;
		clearIndicators();
	});
	li.addEventListener("dragover", (e) => {
		if (!dragIds) return;
		e.preventDefault();
		const pos = dropPosition(e, li, group);
		if (!li.classList.contains(`drop-${pos}`)) {
			clearIndicators();
			li.classList.add(`drop-${pos}`);
		}
	});
	li.addEventListener("drop", (e) => {
		if (!dragIds) return;
		e.preventDefault();
		const pos = dropPosition(e, li, group);
		const els = dragIds.flatMap((id) => S.findLayer(id) ?? []);
		dragIds = null;
		clearIndicators();
		if (!els.length || els.some((x) => x === el || x.contains(el))) return;
		S.moveLayersTo(els, el, pos);
		if (pos === "inside") S.collapsed.delete(el.id);
		S.setSelection(els);
		S.commit();
	});
	return li;
}

function dropPosition(e: DragEvent, li: HTMLLIElement, isGroup: boolean): MovePosition {
	const r = li.getBoundingClientRect();
	const t = (e.clientY - r.top) / r.height;
	if (isGroup && t > 0.3 && t < 0.7) return "inside";
	return t < 0.5 ? "above" : "below";
}

function clearIndicators() {
	for (const n of tree.querySelectorAll(".drop-above, .drop-below, .drop-inside, .dragging")) {
		n.classList.remove("drop-above", "drop-below", "drop-inside", "dragging");
	}
}

function onRowClick(e: MouseEvent, el: Layer) {
	if (e.target instanceof HTMLElement && e.target.isContentEditable) return;
	const sel = S.getSelection();
	if (e.ctrlKey || e.metaKey) {
		S.setSelection(sel.includes(el) ? sel.filter((s) => s !== el) : [...sel, el]);
	} else if (e.shiftKey && lastClicked?.isConnected) {
		const rows = S.$$(".layer-row", tree).flatMap((r) => S.findLayer(r.dataset.id) ?? []);
		const a = rows.indexOf(lastClicked);
		const b = rows.indexOf(el);
		if (a >= 0 && b >= 0) S.setSelection(S.topmostOnly(rows.slice(Math.min(a, b), Math.max(a, b) + 1)));
		return;
	} else {
		S.setSelection([el]);
	}
	lastClicked = el;
}

function startRename(nameEl: HTMLElement, el: Layer) {
	renaming = true;
	try {
		nameEl.contentEditable = "plaintext-only";
	} catch {
		nameEl.contentEditable = "true";
	}
	nameEl.focus();
	const range = document.createRange();
	range.selectNodeContents(nameEl);
	getSelection()?.removeAllRanges();
	getSelection()?.addRange(range);

	const finish = (save: boolean) => {
		if (!renaming) return;
		renaming = false;
		nameEl.removeAttribute("contenteditable");
		const v = (nameEl.textContent ?? "").trim();
		if (save && v) el.dataset.name = v;
		S.commit();
	};
	nameEl.addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Enter") {
			e.preventDefault();
			finish(true);
		} else if (e.key === "Escape") finish(false);
	});
	nameEl.addEventListener("blur", () => finish(true), { once: true });
}

S.renameLayer = (el) => {
	const nameEl = tree.querySelector<HTMLElement>(`.layer-row[data-id="${CSS.escape(el.id)}"] .layer-name`);
	if (nameEl) startRename(nameEl, el);
};

S.initLayersPanel = () => {
	tree = S.$("#layerTree");
	S.on("render", (parts) => {
		if (parts.has("layers")) render();
	});
	// Expand groups that contain the selection so selected rows are visible.
	S.on("selection", () => {
		for (const el of S.getSelection()) {
			for (let p = el.parentElement; p && p !== S.artboard; p = p.parentElement) S.collapsed.delete(p.id);
		}
	});
};
