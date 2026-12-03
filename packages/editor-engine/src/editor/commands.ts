/* Design Studio: commands, menus, context menu, toolbar, keyboard shortcuts, clipboard and startup. */
import { primaryArtboard } from "@design-studio/document";
import type { ProjectBackend } from "../api";
import { brandStore, parseBrandKit } from "../brand";
import { type HChild, type Layer, S, type Settings } from "../engine/core";
import { loadStartupState } from "../io/browser-storage";
import { startBrowserSession, startProjectSession } from "../project/session";
import { openAgentSettings, openOnboarding } from "../shell-events";

declare module "../engine/core" {
	interface Studio {
		/** Opens the canvas context menu at client coordinates (items depend on whether anything is selected). */
		showContextMenu(x: number, y: number): void;
	}
}

// ---------- Templates ----------
const TEMPLATE_NIKE = () =>
	'<div id="artboard" data-name="Nike React Gato" style="width: 960px; height: 976px; ' +
	'background-image: linear-gradient(135deg, #f7dffa 0%, #c5bbe8 30%, #9a9cdb 55%, #6e7cc5 78%, #4961b7 100%);">' +
	'<div id="layer-1" data-type="text" data-name="Title" style="position: absolute; left: 38px; top: 34px; white-space: pre; ' +
	"font-family: 'Anton', Impact, sans-serif; font-size: 130px; font-weight: 400; line-height: 0.88; letter-spacing: 2.6px; color: #111111;\">" +
	"NIKE REACT\nGATO</div>" +
	'<div id="layer-2" data-type="vector" data-name="Swoosh" style="position: absolute; left: 43px; top: 288px; width: 144px; height: 63px; color: #111111;">' +
	`${S.vectorSvg("swoosh")}</div></div>`;

const TEMPLATE_BLANK = () =>
	'<div id="artboard" data-name="Untitled" style="width: 1080px; height: 1080px; background-color: #ffffff;"></div>';

// ---------- Commands ----------
const sel = () => S.getSelection();
const has = () => sel().length > 0;
const editable = () => S.topmostOnly(sel()).filter((e) => !S.isLocked(e));
const cmd = S.command;

function copySelection() {
	const els = S.topmostOnly(S.sortByDom(sel()));
	if (!els.length) return "";
	S.clipboard = S.serializeLayers(els);
	return S.clipboard;
}

function pasteCode(code: string) {
	let nodes: Layer[];
	try {
		nodes = S.parseLayersCode(code);
	} catch (err) {
		S.toast(`Couldn't paste: ${err instanceof Error ? err.message : String(err)}`, "error");
		return;
	}
	const existing = new Set(S.allLayers().map((e) => e.id));
	const collides = nodes.some((n) => n instanceof Element && existing.has(n.id));
	S.artboard.append(...nodes);
	S.ensureIds();
	const layers = nodes.filter(S.isLayer);
	if (collides) for (const n of layers) S.moveBy(n, 10, 10); // pasting next to the original makes it visible
	S.setTool("select");
	S.setSelection(layers);
	S.commit();
}

function pasteText(text: string) {
	if (text.trim().startsWith("<")) {
		pasteCode(text);
		return;
	}
	const { w, h } = S.artboardSize();
	const el = S.createLayer("text", { x: w / 2 - 100, y: h / 2 - 30, text: text.replace(/\r\n/g, "\n") });
	S.artboard.append(el);
	S.setSelection([el]);
	S.commit();
}

type BoolSetting = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
const toggleSetting = (key: BoolSetting) => {
	S.settings[key] = !S.settings[key];
	S.saveSettings();
	S.invalidate();
};

const confirmReplace = () =>
	confirm("Replace the current design? Use File › Save project first if you want to keep it. (You can't undo this.)");

// File
cmd("new", {
	label: "New blank design",
	run: () => {
		if (confirmReplace()) S.loadDocument(TEMPLATE_BLANK());
	},
});
cmd("template", {
	label: "New from Nike React Gato template",
	run: () => {
		if (confirmReplace()) S.loadDocument(TEMPLATE_NIKE());
	},
});
cmd("open", { label: "Open project or HTML…", keys: "Ctrl+O", run: S.openProject });
cmd("save", { label: "Save project", keys: "Ctrl+S", run: S.saveProject });
cmd("import-image", { label: "Import image…", keys: "Ctrl+Shift+K", run: S.importImageDialog });
cmd("export", { label: "Export…", keys: "Ctrl+E", run: S.openExportDialog });
cmd("copy-html", { label: "Copy artboard as HTML page", run: () => S.copyText(S.buildExportHTML(), "HTML page copied") });

// Edit
cmd("undo", { label: "Undo", keys: "Ctrl+Z", run: S.undo, enabled: () => S.history.undo.length > 0 });
cmd("redo", { label: "Redo", keys: "Ctrl+Shift+Z", aliases: ["Ctrl+Y"], run: S.redo, enabled: () => S.history.redo.length > 0 });
cmd("cut", {
	label: "Cut",
	keys: "Ctrl+X",
	native: true,
	enabled: has,
	run: () => {
		S.copyText(copySelection(), "Cut");
		S.deleteLayers(editable());
		S.setSelection([]);
		S.commit();
	},
});
cmd("copy", { label: "Copy", keys: "Ctrl+C", native: true, enabled: has, run: () => S.copyText(copySelection(), "Copied") });
cmd("paste", { label: "Paste", keys: "Ctrl+V", native: true, enabled: () => !!S.clipboard.length, run: () => pasteCode(S.clipboard) });
cmd("duplicate", {
	label: "Duplicate",
	keys: "Ctrl+D",
	enabled: has,
	run: () => {
		const clones = S.duplicateLayers(editable());
		S.setSelection(clones);
		S.commit();
	},
});
cmd("delete", {
	label: "Delete",
	keys: "Del",
	aliases: ["Backspace"],
	enabled: has,
	run: () => {
		S.deleteLayers(editable());
		S.setSelection([]);
		S.commit();
	},
});
cmd("select-all", {
	label: "Select all",
	keys: "Ctrl+A",
	run: () => {
		const parent = sel()[0]?.parentElement;
		const container = parent && S.isGroup(parent) ? parent : S.artboard;
		S.setSelection(S.layerChildren(container).filter((e) => !S.isLocked(e) && !e.hidden));
	},
});
cmd("rename", { label: "Rename layer", keys: "Ctrl+R", enabled: () => sel().length === 1, run: () => S.renameLayer(sel()[0]) });
cmd("copy-layer-html", {
	label: "Copy layer HTML",
	enabled: has,
	run: () => S.copyText(S.serializeLayers(S.topmostOnly(S.sortByDom(sel()))), "Layer HTML copied"),
});

// Object
cmd("group", {
	label: "Group selection",
	keys: "Ctrl+G",
	enabled: () => editable().length > 0,
	run: () => {
		const g = S.groupLayers(editable());
		if (!g) return;
		S.setSelection([g]);
		S.commit();
	},
});
cmd("ungroup", {
	label: "Ungroup",
	keys: "Ctrl+Shift+G",
	enabled: () => sel().some(S.isGroup),
	run: () => {
		S.setSelection(S.ungroupLayers(sel().filter(S.isGroup)));
		S.commit();
	},
});
for (const [id, label, keys] of [
	["front", "Bring to front", "Ctrl+Shift+]"],
	["forward", "Bring forward", "Ctrl+]"],
	["backward", "Send backward", "Ctrl+["],
	["back", "Send to back", "Ctrl+Shift+["],
] as const) {
	cmd(id, {
		label,
		keys,
		enabled: has,
		run: () => {
			S.arrange(editable(), id);
			S.commit();
		},
	});
}
cmd("flip-h", {
	label: "Flip horizontal",
	keys: "Shift+H",
	enabled: has,
	run: () => {
		S.flipLayers(editable(), "h");
		S.commit();
	},
});
cmd("flip-v", {
	label: "Flip vertical",
	keys: "Shift+V",
	enabled: has,
	run: () => {
		S.flipLayers(editable(), "v");
		S.commit();
	},
});
cmd("toggle-lock", {
	label: "Lock / unlock",
	keys: "Ctrl+Shift+L",
	enabled: has,
	run: () => {
		const lock = !sel().every((e) => e.hasAttribute("data-locked"));
		for (const e of sel()) e.toggleAttribute("data-locked", lock);
		S.commit();
	},
});
cmd("toggle-hide", {
	label: "Show / hide",
	keys: "Ctrl+Shift+H",
	enabled: has,
	run: () => {
		const hide = !sel().every((e) => e.hidden);
		for (const e of sel()) e.hidden = hide;
		S.commit();
	},
});
for (const [id, label, keys, mode] of [
	["align-left", "Align left", "Alt+A", "left"],
	["align-hcenter", "Align horizontal centers", "Alt+H", "hcenter"],
	["align-right", "Align right", "Alt+D", "right"],
	["align-top", "Align top", "Alt+W", "top"],
	["align-vmiddle", "Align vertical centers", "Alt+V", "vmiddle"],
	["align-bottom", "Align bottom", "Alt+S", "bottom"],
] as const) {
	cmd(id, {
		label,
		keys,
		enabled: has,
		run: () => {
			S.alignLayers(editable(), mode);
			S.commit();
		},
	});
}

// View
cmd("zoom-in", { label: "Zoom in", keys: "Ctrl+=", aliases: ["Ctrl+Shift+="], run: () => S.zoomBy(1.25) });
cmd("zoom-out", { label: "Zoom out", keys: "Ctrl+-", run: () => S.zoomBy(0.8) });
cmd("zoom-fit", { label: "Zoom to fit", keys: "Shift+1", run: () => S.zoomToFit() });
cmd("zoom-100", { label: "Actual size (100%)", keys: "Shift+0", run: () => S.zoomAt(1) });
cmd("zoom-selection", { label: "Zoom to selection", keys: "Shift+2", enabled: has, run: () => S.zoomToSelection() });
cmd("show-grid", { label: "Show grid", keys: "Ctrl+'", checked: () => S.settings.showGrid, run: () => toggleSetting("showGrid") });
cmd("snap-objects", { label: "Snap to objects", checked: () => S.settings.snapObjects, run: () => toggleSetting("snapObjects") });
cmd("snap-grid", { label: "Snap to grid", checked: () => S.settings.snapGrid, run: () => toggleSetting("snapGrid") });
cmd("toggle-code", { label: "Code panel", keys: "Ctrl+J", checked: () => S.settings.codeOpen, run: () => S.toggleCodePanel() });
cmd("toggle-agent", {
	label: "Design agent",
	keys: "Ctrl+L",
	checked: () => S.$(".studio").classList.contains("agent-open"),
	run: () => S.toggleAgentPanel(),
});

// Tools
/** Tools: id, icon, tooltip name, command label (menus and the shortcuts dialog), shortcut. */
const TOOLS: [tool: string, icon: string, name: string, label: string, key: string][] = [
	["select", "select", "Move", "Move / select", "V"],
	["hand", "hand", "Hand", "Hand: pan the canvas (or hold Space)", "H"],
	["rect", "rect", "Rectangle", "Rectangle", "R"],
	["ellipse", "ellipse", "Ellipse", "Ellipse", "O"],
	["line", "line", "Line", "Line", "L"],
	["text", "text", "Text", "Text", "T"],
];
for (const [tool, , , label, key] of TOOLS) cmd(`tool-${tool}`, { label, keys: key, run: () => S.setTool(tool) });

cmd("shortcuts", { label: "Keyboard shortcuts", keys: "?", aliases: ["Shift+/"], run: () => openShortcuts() });
cmd("run-setup", { label: "Run setup again", run: () => openOnboarding.emit() });
cmd("agent-settings", { label: "Agent settings…", run: () => openAgentSettings.emit() });

// ---------- Keyboard ----------
const normalize = (label: string) => {
	const parts = label.toLowerCase().split("+");
	let key = parts.pop() ?? "";
	if (key === "" && label.endsWith("+")) key = "+";
	const mods = new Set(parts.map((p) => (p === "ctrl" || p === "cmd" ? "mod" : p)));
	return ["mod", "alt", "shift"]
		.filter((m) => mods.has(m))
		.concat(key)
		.join("+");
};

const CODE_KEYS: Record<string, string> = {
	Equal: "=",
	Minus: "-",
	BracketLeft: "[",
	BracketRight: "]",
	Quote: "'",
	Backquote: "`",
	Slash: "/",
	Delete: "del",
	Backspace: "backspace",
	Escape: "esc",
	Enter: "enter",
	NumpadEnter: "enter",
	NumpadAdd: "=",
	NumpadSubtract: "-",
};

const comboOf = (e: KeyboardEvent) => {
	let key: string;
	if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase();
	else if (/^(Digit|Numpad)\d$/.test(e.code)) key = e.code.slice(-1);
	else key = CODE_KEYS[e.code] || e.key.toLowerCase();
	return [(e.ctrlKey || e.metaKey) && "mod", e.altKey && "alt", e.shiftKey && "shift", key].filter(Boolean).join("+");
};

const KEYMAP = new Map<string, string>();
const buildKeymap = () => {
	for (const [id, c] of S.commands) {
		if (c.native) continue; // cut/copy/paste go through the browser's clipboard events
		for (const k of [c.keys, ...(c.aliases || [])]) if (k && k !== "?") KEYMAP.set(normalize(k), id);
	}
};

const isTyping = (t: EventTarget | null) =>
	t instanceof Element && ((t instanceof HTMLElement && t.isContentEditable) || !!t.closest("input, textarea, select, .CodeMirror"));
const nudgeCommit = S.debounce(() => S.commit(), 400);

function onKeyDown(e: KeyboardEvent) {
	if (openMenu && e.key === "Escape") {
		closeMenus();
		return;
	}
	if (document.querySelector("dialog[open]") || isTyping(e.target)) return;

	const arrows: Partial<Record<string, [number, number]>> = {
		ArrowLeft: [-1, 0],
		ArrowRight: [1, 0],
		ArrowUp: [0, -1],
		ArrowDown: [0, 1],
	};
	const arrow = arrows[e.key];
	if (arrow && !e.ctrlKey && !e.metaKey && !e.altKey) {
		e.preventDefault();
		const step = e.shiftKey ? 10 : 1;
		const els = editable();
		if (!els.length) return;
		for (const el of els) S.moveBy(el, arrow[0] * step, arrow[1] * step);
		S.invalidate(["overlay", "props", "code", "status"]);
		nudgeCommit();
		return;
	}

	const combo = comboOf(e);
	if (combo === "esc") {
		e.preventDefault();
		if (S.tool !== "select") S.setTool("select");
		else {
			const parent = sel()[0]?.parentElement;
			S.setSelection(parent && S.isGroup(parent) ? [parent] : []);
		}
		return;
	}
	if (combo === "enter") {
		const s = sel();
		if (s.length !== 1) return;
		e.preventDefault();
		if (S.typeOf(s[0]) === "text") S.startTextEdit(s[0]);
		else if (S.isGroup(s[0])) S.setSelection(S.layerChildren(s[0]));
		return;
	}
	const id = KEYMAP.get(combo);
	if (id) {
		e.preventDefault();
		S.run(id);
	}
}

function onCopy(e: ClipboardEvent, cut: boolean) {
	if (isTyping(e.target) || !has()) return;
	e.preventDefault();
	e.clipboardData?.setData("text/plain", copySelection());
	if (cut) {
		S.deleteLayers(editable());
		S.setSelection([]);
		S.commit();
	}
}

function onPaste(e: ClipboardEvent) {
	if (isTyping(e.target) || document.querySelector("dialog[open]") || !e.clipboardData) return;
	const files = [...e.clipboardData.items]
		.filter((i) => i.kind === "file" && i.type.startsWith("image/"))
		.flatMap((i) => i.getAsFile() ?? []);
	if (files.length) {
		e.preventDefault();
		S.importImages(files);
		return;
	}
	const text = e.clipboardData.getData("text/plain");
	if (text) {
		e.preventDefault();
		pasteText(text);
	}
}

// ---------- Menus ----------
const MENUS: [string, string[]][] = [
	["File", ["new", "template", "-", "open", "save", "-", "import-image", "-", "export", "copy-html"]],
	["Edit", ["undo", "redo", "-", "cut", "copy", "paste", "duplicate", "delete", "-", "select-all", "rename", "copy-layer-html"]],
	[
		"Object",
		[
			"group",
			"ungroup",
			"-",
			"front",
			"forward",
			"backward",
			"back",
			"-",
			"align-left",
			"align-hcenter",
			"align-right",
			"align-top",
			"align-vmiddle",
			"align-bottom",
			"-",
			"flip-h",
			"flip-v",
			"-",
			"toggle-lock",
			"toggle-hide",
		],
	],
	[
		"View",
		[
			"zoom-in",
			"zoom-out",
			"zoom-fit",
			"zoom-100",
			"zoom-selection",
			"-",
			"show-grid",
			"snap-objects",
			"snap-grid",
			"-",
			"toggle-code",
			"toggle-agent",
		],
	],
	["Help", ["run-setup", "agent-settings", "-", "shortcuts"]],
];

let openMenu: { btn: HTMLElement | null; menu: HTMLElement } | null = null;

function menuEl(items: string[]) {
	return S.h(
		"div",
		{ class: "menu" },
		items.map((id) => {
			if (id === "-") return S.h("div", { class: "menu-sep" });
			const c = S.commands.get(id);
			if (!c) return null;
			const enabled = !c.enabled || c.enabled();
			return S.h(
				"button",
				{
					class: "menu-item",
					disabled: !enabled,
					onclick: () => {
						closeMenus();
						S.run(id);
					},
				},
				S.h("span", { class: "menu-check" }, c.checked?.() ? "✓" : ""),
				S.h("span", { class: "menu-label" }, c.label),
				S.h("span", { class: "menu-keys" }, c.keys || ""),
			);
		}),
	);
}

function placeMenu(menu: HTMLElement, x: number, y: number) {
	S.$("#menuLayer").append(menu);
	const r = menu.getBoundingClientRect();
	menu.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
	menu.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
}

function showMenu(btn: HTMLElement, items: string[]) {
	closeMenus();
	const r = btn.getBoundingClientRect();
	const menu = menuEl(items);
	placeMenu(menu, r.left, r.bottom + 4);
	btn.classList.add("open");
	openMenu = { btn, menu };
}

function closeMenus() {
	S.$("#menuLayer").replaceChildren();
	openMenu?.btn?.classList.remove("open");
	openMenu = null;
}

S.showContextMenu = (x, y) => {
	closeMenus();
	const items = has()
		? [
				"cut",
				"copy",
				"paste",
				"duplicate",
				"delete",
				"-",
				"front",
				"forward",
				"backward",
				"back",
				"-",
				"group",
				"ungroup",
				"-",
				"flip-h",
				"flip-v",
				"-",
				"toggle-lock",
				"toggle-hide",
				"rename",
				"-",
				"copy-layer-html",
				"zoom-selection",
			]
		: ["paste", "select-all", "-", "import-image", "-", "zoom-fit", "zoom-100", "-", "show-grid"];
	const menu = menuEl(items);
	placeMenu(menu, x, y);
	openMenu = { btn: null, menu };
};

function buildMenubar() {
	const bar = S.$("#menubar");
	for (const [label, items] of MENUS) {
		const btn = S.h("button", { class: "menu-btn" }, label);
		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			if (openMenu?.btn === btn) closeMenus();
			else showMenu(btn, items);
		});
		btn.addEventListener("mouseenter", () => {
			if (openMenu?.btn && openMenu.btn !== btn) showMenu(btn, items);
		});
		bar.append(btn);
	}
	window.addEventListener(
		"pointerdown",
		(e: PointerEvent) => {
			const t = e.target;
			if (openMenu && !(t instanceof Element && (t.closest(".menu") || t.closest(".menu-btn")))) closeMenus();
		},
		true,
	);
	window.addEventListener("blur", closeMenus);
	window.addEventListener("resize", closeMenus);
}

// ---------- Toolbar ----------
function buildToolbar() {
	const bar = S.$("#tools");
	const buttons: HTMLButtonElement[] = [];
	for (const [tool, icon, name] of TOOLS) {
		const b = S.h(
			"button",
			{ class: "tool-btn", title: S.tip(name, `tool-${tool}`), "aria-label": name, dataset: { tool }, onclick: () => S.setTool(tool) },
			S.icon(icon, 18),
		);
		buttons.push(b);
		bar.append(b);
		if (tool === "hand") bar.append(S.h("span", { class: "tool-sep" }));
	}

	const shapesBtn = S.h(
		"button",
		{ class: "tool-btn", title: "Shapes and HTML blocks", "aria-label": "Shapes and HTML blocks", dataset: { tool: "shapes" } },
		S.icon("shapes", 18),
		S.icon("chevronDown", 10),
	);
	shapesBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		if (openMenu?.btn === shapesBtn) return closeMenus();
		closeMenus();
		const items: HTMLElement[] = Object.entries(S.SHAPES).map(([key, s]) =>
			S.h(
				"button",
				{
					class: "menu-item",
					onclick: () => {
						closeMenus();
						S.setTool(`shape:${key}`);
					},
				},
				S.h("span", { class: "shape-preview", html: S.vectorSvg(key) }),
				S.h("span", { class: "menu-label" }, s.label),
				S.h("span", { class: "menu-keys" }, ""),
			),
		);
		items.push(S.h("div", { class: "menu-sep" }));
		items.push(
			S.h(
				"button",
				{
					class: "menu-item",
					onclick: () => {
						closeMenus();
						S.setTool("html");
					},
				},
				S.h("span", { class: "shape-preview" }, S.icon("html", 16)),
				S.h("span", { class: "menu-label" }, "HTML block (write your own HTML)"),
				S.h("span", { class: "menu-keys" }, ""),
			),
		);
		const menu = S.h("div", { class: "menu" }, items);
		const r = shapesBtn.getBoundingClientRect();
		placeMenu(menu, r.left, r.bottom + 4);
		shapesBtn.classList.add("open");
		openMenu = { btn: shapesBtn, menu };
	});
	bar.append(shapesBtn);
	bar.append(
		S.h(
			"button",
			{
				class: "tool-btn",
				title: S.tip("Import image", "import-image"),
				"aria-label": "Import image",
				onclick: () => S.importImageDialog(),
			},
			S.icon("image", 18),
		),
	);

	const sync = () => {
		for (const b of buttons) b.classList.toggle("active", b.dataset.tool === S.tool);
		shapesBtn.classList.toggle("active", S.tool.startsWith("shape:") || S.tool === "html");
	};
	S.on("tool", sync);
	sync();

	// Top bar: tooltips name the command and its shortcut, from the same command table as the menus.
	for (const [sel, label, id] of [
		["#zoomOut", "Zoom out", "zoom-out"],
		["#zoomLabel", "Zoom to fit", "zoom-fit"],
		["#zoomIn", "Zoom in", "zoom-in"],
		["#agentToggle", "Agent", "toggle-agent"],
		["#exportBtn", "Export", "export"],
	] as const) {
		S.$(sel).title = S.tip(label, id);
	}
	S.$("#zoomIn").addEventListener("click", () => S.zoomBy(1.25));
	S.$("#zoomOut").addEventListener("click", () => S.zoomBy(0.8));
	S.$("#zoomLabel").addEventListener("click", () => S.zoomToFit());
	S.$("#exportBtn").addEventListener("click", () => S.openExportDialog());
}

// ---------- Shortcuts dialog ----------
function openShortcuts() {
	const dlg = S.$<HTMLDialogElement>("#shortcutsDialog");
	const groups: [string, string[]][] = [
		["Tools", ["tool-select", "tool-hand", "tool-rect", "tool-ellipse", "tool-line", "tool-text", "import-image"]],
		["Edit", ["undo", "redo", "cut", "copy", "paste", "duplicate", "delete", "select-all", "rename"]],
		["Arrange", ["group", "ungroup", "front", "forward", "backward", "back", "flip-h", "flip-v", "toggle-lock", "toggle-hide"]],
		["Align", ["align-left", "align-hcenter", "align-right", "align-top", "align-vmiddle", "align-bottom"]],
		[
			"View & file",
			[
				"zoom-in",
				"zoom-out",
				"zoom-fit",
				"zoom-100",
				"zoom-selection",
				"show-grid",
				"toggle-code",
				"toggle-agent",
				"save",
				"open",
				"export",
			],
		],
	];
	const extra: [string, string][] = [
		["Space + drag / middle mouse", "Pan the canvas"],
		["Ctrl + scroll", "Zoom around the cursor"],
		["Shift + drag", "Keep proportions / move in one direction"],
		["Alt + drag", "Duplicate while moving, or resize from the center"],
		["Ctrl + drag", "Move without snapping"],
		["Ctrl + click", "Select a layer inside a group"],
		["Double-click", "Edit text / step into a group"],
		["Enter / Esc", "Edit text or enter group / select parent or deselect"],
		["Arrows (Shift)", "Nudge by 1 px (10 px)"],
		["Ctrl + Enter (code panel)", "Apply code changes"],
	];
	const table = (rows: [HChild, HChild][]) =>
		S.h(
			"table",
			{},
			rows.map(([k, v]) => S.h("tr", {}, S.h("td", {}, S.h("kbd", {}, k)), S.h("td", {}, v))),
		);
	dlg.replaceChildren(
		S.h(
			"div",
			{ class: "dialog-body wide" },
			S.h("h2", {}, "Keyboard shortcuts"),
			S.h(
				"div",
				{ class: "shortcut-grid" },
				groups.map(([title, ids]) =>
					S.h("div", {}, S.h("h3", {}, title), table(ids.map((id) => [S.commands.get(id)?.keys, S.commands.get(id)?.label]))),
				),
				S.h("div", {}, S.h("h3", {}, "Mouse & more"), table(extra)),
			),
			S.h("div", { class: "dlg-actions" }, S.h("button", { class: "btn primary", type: "button", onclick: () => dlg.close() }, "Close")),
		),
	);
	dlg.showModal();
}

// ---------- Startup ----------
// Called once by startStudio (src/index.ts) after React has rendered the studio shell. With a project,
// the document comes from (and is saved to) the project; otherwise from the browser autosave.
export async function startApp(project?: ProjectBackend) {
	S.artboard = S.$("#artboard");
	document.head.append(S.h("style", {}, S.ARTBOARD_BASE_CSS));
	S.loadFonts();

	const [saved, loaded] = await Promise.all([loadStartupState(), project?.load()]);
	if (saved.settings) Object.assign(S.settings, saved.settings);
	const brand = S.settings.brand == null ? null : parseBrandKit(S.settings.brand);
	if (brand && !brand.ok) console.warn(`Ignored the saved brand kit: ${brand.error}`);
	S.settings.brand = brand?.ok ? brand.kit : null;
	brandStore.replace(S.settings.brand);
	if (project && loaded) {
		// No template fallback here: autosaving it would overwrite the project.
		S.applyArtboardHTML(primaryArtboard(loaded).html);
		S.resetHistory();
		startProjectSession(project, loaded);
	} else {
		try {
			S.applyArtboardHTML(saved.artboard || TEMPLATE_NIKE());
		} catch (err) {
			console.warn("Saved design couldn't be loaded; starting from the template.", err);
			S.applyArtboardHTML(TEMPLATE_NIKE());
		}
		S.resetHistory();
		startBrowserSession();
	}

	S.initCanvas();
	S.initLayersPanel();
	S.initPropsPanel();
	S.initCodePanel();
	S.initAgentPanel();
	buildToolbar();
	buildMenubar();
	buildKeymap();

	window.addEventListener("keydown", onKeyDown);
	document.addEventListener("copy", (e) => onCopy(e, false));
	document.addEventListener("cut", (e) => onCopy(e, true));
	document.addEventListener("paste", onPaste);
	window.addEventListener("beforeunload", () => S.saveNow());

	requestAnimationFrame(() => {
		S.zoomToFit();
		S.invalidate();
	});
}
