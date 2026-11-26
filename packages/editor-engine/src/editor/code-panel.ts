/* Design Studio: code panel. Shows the selected layers' HTML (or the whole artboard) and applies edits
   back to the canvas, live as you type or on Ctrl+Enter. */
import CodeMirror from "codemirror";
import "codemirror/mode/htmlmixed/htmlmixed";
import { type Layer, S, type Settings } from "../engine/core";

declare module "../engine/core" {
	interface Studio {
		initCodePanel(): void;
		/** Opens or collapses the code dock (toggles when `open` is omitted). */
		toggleCodePanel(open?: boolean): void;
	}
}

// Assigned by initCodePanel() before anything else in this module runs.
let dock: HTMLElement;
let body: HTMLElement;
let cm: CodeMirror.Editor | undefined;
let statusEl: HTMLElement;
let dirty = false;
let suppress = false;
const setValue = (editor: CodeMirror.Editor, v: string) => {
	suppress = true;
	const { left, top } = editor.getScrollInfo();
	editor.setValue(v);
	editor.clearHistory();
	editor.scrollTo(left, top);
	suppress = false;
};

function setStatus(text: string, kind = "") {
	statusEl.textContent = text;
	statusEl.className = `code-status ${kind}`;
}

const isCodeTab = (tab: string | undefined): tab is Settings["codeTab"] => tab === "element" || tab === "artboard";

function render(force = false) {
	if (!S.settings.codeOpen || !cm) return;
	if (!force && cm.hasFocus()) return; // never rewrite code under the user's cursor
	let code: string;
	let readOnly = false;
	if (S.settings.codeTab === "element") {
		const sel = S.topmostOnly(S.sortByDom(S.getSelection()));
		if (sel.length) code = S.serializeLayers(sel);
		else {
			code =
				"<!-- Select a layer on the canvas or in the Layers panel to see and edit its HTML.\n     Switch to the Artboard tab to edit the whole design at once. -->";
			readOnly = true;
		}
	} else {
		code = S.serializeArtboard();
	}
	if (code !== cm.getValue()) setValue(cm, code);
	cm.setOption("readOnly", readOnly);
	dirty = false;
	if (!statusEl.classList.contains("error"))
		setStatus(readOnly ? "" : S.settings.liveCode ? "Live: edits apply as you type" : "Press Ctrl+Enter to apply");
	for (const t of dock.querySelectorAll<HTMLElement>(".code-tab")) t.classList.toggle("active", t.dataset.tab === S.settings.codeTab);
}

function applyElementCode(code: string) {
	const sel = S.topmostOnly(S.sortByDom(S.getSelection()));
	if (!sel.length) throw new Error("Nothing is selected.");
	const parent = sel[0].parentElement;
	if (!sel.every((e) => e.parentElement === parent)) {
		throw new Error("The selected layers are in different groups. Edit them one at a time, or use the Artboard tab.");
	}
	const nodes = S.parseLayersCode(code);
	for (const n of nodes) sel[0].before(n);
	for (const e of sel) e.remove();
	S.ensureIds();
	S.selection = nodes.filter(S.isLayer); // set directly: the editor keeps the user's text and cursor
	S.commit();
	S.emit("selection");
}

function applyArtboardCode(code: string) {
	const ids = S.getSelection().map((e) => e.id);
	S.applyArtboardHTML(code);
	S.selection = ids.map(S.findLayer).filter((e): e is Layer => !!e);
	S.commit();
	S.emit("selection");
}

function apply() {
	if (!dirty || !cm) return;
	try {
		if (S.settings.codeTab === "element") applyElementCode(cm.getValue());
		else applyArtboardCode(cm.getValue());
		dirty = false;
		setStatus("Applied to the canvas", "ok");
	} catch (err) {
		setStatus(err instanceof Error ? err.message : String(err), "error");
	}
}
const applyLater = S.debounce(apply, 500);

function applyNow() {
	applyLater.cancel();
	apply();
}

function onEdit() {
	if (suppress) return;
	dirty = true;
	if (S.settings.liveCode) {
		setStatus("Editing…", "pending");
		applyLater();
	} else setStatus("Unapplied changes: press Ctrl+Enter or Apply", "pending");
}

function onBlur() {
	if (dirty && S.settings.liveCode) applyNow();
	if (!dirty) setTimeout(() => S.invalidate("code"), 0); // re-format once the user leaves the editor
}

function setTab(tab: Settings["codeTab"]) {
	if (dirty) applyNow();
	S.settings.codeTab = tab;
	S.saveSettings();
	statusEl.classList.remove("error");
	render(true);
}

S.toggleCodePanel = (open = !S.settings.codeOpen) => {
	S.settings.codeOpen = open;
	S.saveSettings();
	dock.classList.toggle("collapsed", !open);
	S.$("#codeToggle").replaceChildren(S.icon(open ? "chevronDown" : "chevronRight", 14));
	if (open) {
		render(true);
		cm?.refresh();
	}
	S.invalidate("overlay");
};

function setHeight(h: number) {
	const max = Math.max(160, window.innerHeight * 0.75);
	S.settings.codeHeight = S.clamp(h, 120, max);
	document.documentElement.style.setProperty("--code-h", `${S.settings.codeHeight}px`);
	cm?.refresh();
	S.invalidate("overlay");
}

S.initCodePanel = () => {
	dock = S.$("#codeDock");
	body = S.$("#codeBody");
	statusEl = S.$("#codeStatus");

	const editor = CodeMirror(body, {
		value: "",
		mode: "htmlmixed",
		theme: "material-darker",
		lineNumbers: true,
		lineWrapping: false,
		tabSize: 2,
		indentUnit: 2,
		indentWithTabs: false,
		extraKeys: {
			"Ctrl-Enter": applyNow,
			"Cmd-Enter": applyNow,
			Tab: (c) => c.execCommand("insertSoftTab"),
		},
	});
	cm = editor;
	editor.on("change", (_, change) => {
		if (change.origin !== "setValue") onEdit();
	});
	editor.on("blur", onBlur);

	for (const t of dock.querySelectorAll<HTMLElement>(".code-tab")) {
		t.addEventListener("click", () => {
			const tab = t.dataset.tab;
			if (isCodeTab(tab)) setTab(tab);
		});
	}

	const live = S.$<HTMLInputElement>("#codeLive");
	live.checked = S.settings.liveCode;
	live.addEventListener("change", () => {
		S.settings.liveCode = live.checked;
		S.saveSettings();
		if (live.checked && dirty) applyNow();
		else setStatus(live.checked ? "Live: edits apply as you type" : "Press Ctrl+Enter to apply");
	});
	S.$("#codeApply").addEventListener("click", applyNow);
	S.$("#codeFormat").addEventListener("click", () => {
		if (dirty) applyNow();
		if (!dirty) render(true);
	});
	S.$("#codeCopy").addEventListener("click", () => S.copyText(editor.getValue(), "Code copied"));
	S.$("#codeToggle").addEventListener("click", () => S.toggleCodePanel());
	S.$("#codeHead").addEventListener("dblclick", (e) => {
		if (!(e.target instanceof Element && e.target.closest("button, input, label"))) S.toggleCodePanel();
	});

	const resizer = S.$("#dockResizer");
	resizer.addEventListener("pointerdown", (e) => {
		if (!S.settings.codeOpen) return;
		e.preventDefault();
		resizer.setPointerCapture(e.pointerId);
		const y0 = e.clientY;
		const h0 = S.settings.codeHeight;
		const move = (ev: PointerEvent) => setHeight(h0 - (ev.clientY - y0));
		const up = () => {
			resizer.removeEventListener("pointermove", move);
			resizer.removeEventListener("pointerup", up);
			S.saveSettings();
		};
		resizer.addEventListener("pointermove", move);
		resizer.addEventListener("pointerup", up);
	});

	setHeight(S.settings.codeHeight);
	S.toggleCodePanel(S.settings.codeOpen);
	S.on("render", (parts) => {
		if (parts.has("code")) render();
	});
};
