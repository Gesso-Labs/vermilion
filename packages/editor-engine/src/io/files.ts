/* Design Studio: images, project files, HTML/PNG/JPG/SVG export, clipboard helpers. */
import { parseProjectFile, primaryArtboard } from "@design-studio/document";
import { toCanvas, toJpeg, toPng, toSvg } from "html-to-image";
import { S } from "../engine/core";
import { currentProjectFile, isProjectMode, projectState } from "../project/session";

/** An image ready to place: a data URL (downscaled when large) and its pixel size. */
export interface PreparedImage {
	src: string;
	w: number;
	h: number;
}

export type ImageFormat = "png" | "jpg" | "svg";
export type ExportScope = "artboard" | "selection";

export interface ImageExportOptions {
	format: ImageFormat;
	scale: number;
	scope: ExportScope;
}

declare module "../engine/core" {
	interface Studio {
		copyText(text: string, message?: string): Promise<void>;
		/** Loads an image URL; large photos are downscaled (longest side `max`) so projects stay small enough to autosave. */
		prepareImage(url: string, max?: number): Promise<PreparedImage>;
		/** Adds image files as layers centered on `at` (artboard coordinates; default: the artboard center). */
		importImages(files: Iterable<File>, at?: { x: number; y: number }): Promise<void>;
		importImageDialog(): Promise<void>;
		replaceImage(el: HTMLImageElement): Promise<void>;
		saveProject(): void;
		/** Opens a saved .studio.json project, or an exported .html file (anything with an element id="artboard"). */
		openProject(): Promise<void>;
		buildExportHTML(): string;
		/** Renders the artboard to a canvas at `pixelRatio`; `filter(node)` returning false leaves a node out. */
		renderArtboardCanvas(pixelRatio: number, filter?: (node: HTMLElement) => boolean): Promise<HTMLCanvasElement>;
		exportImage(opts: ImageExportOptions): Promise<void>;
		/** A PNG of the artboard with its longest side at `maxSide` px, or null while a text layer is being edited. */
		renderThumbnail(maxSide: number): Promise<Blob | null>;
		openExportDialog(): void;
	}
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const slug = (s: string | null | undefined) =>
	(s || "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "") || "design";
const designName = () => S.artboard.dataset.name || "design";

S.copyText = async (text, message = "Copied to clipboard") => {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		const t = S.h("textarea", { style: { position: "fixed", opacity: "0" } }, text);
		document.body.append(t);
		t.select();
		document.execCommand("copy");
		t.remove();
	}
	S.toast(message);
};

// ---------- Images ----------
const loadImg = (src: string) =>
	new Promise<HTMLImageElement>((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("That file couldn't be read as an image."));
		img.src = src;
	});

S.prepareImage = async (url, max = 2000) => {
	const img = await loadImg(url);
	const w = img.naturalWidth || 300;
	const h = img.naturalHeight || 300;
	const type = /^data:([^;,]+)/.exec(url)?.[1] || "";
	if (Math.max(w, h) <= max || type === "image/svg+xml" || type === "image/gif") return { src: url, w, h };
	const scale = max / Math.max(w, h);
	const c = document.createElement("canvas");
	c.width = Math.round(w * scale);
	c.height = Math.round(h * scale);
	const ctx = c.getContext("2d");
	if (!ctx) throw new Error("That image couldn't be resized.");
	ctx.drawImage(img, 0, 0, c.width, c.height);
	const out = type === "image/jpeg" ? "image/jpeg" : "image/png";
	return { src: c.toDataURL(out, 0.9), w: c.width, h: c.height };
};

const readImage = async (file: Blob) => S.prepareImage(await S.readAsDataURL(file));

S.importImages = async (files, at) => {
	const { w: aw, h: ah } = S.artboardSize();
	const center = at || { x: aw / 2, y: ah / 2 };
	const created: HTMLElement[] = [];
	for (const file of files) {
		try {
			const { src, w, h } = await readImage(file);
			const fit = Math.min(1, (aw * 0.6) / w, (ah * 0.6) / h);
			const iw = w * fit;
			const ih = h * fit;
			const offset = created.length * 20;
			const el = S.createLayer("image", {
				src,
				x: center.x - iw / 2 + offset,
				y: center.y - ih / 2 + offset,
				w: iw,
				h: ih,
				name: (file.name || "Image").replace(/\.[^.]+$/, ""),
			});
			S.artboard.append(el);
			created.push(el);
		} catch (err) {
			S.toast(errorMessage(err), "error");
		}
	}
	if (created.length) {
		S.setTool("select");
		S.setSelection(created);
		S.commit();
	}
};

S.importImageDialog = async () => {
	const files = await S.pickFiles("image/*", true);
	if (files.length) S.importImages(files);
};

S.replaceImage = async (el) => {
	const [file] = await S.pickFiles("image/*");
	if (!file) return;
	try {
		el.src = (await readImage(file)).src;
		S.commit();
	} catch (err) {
		S.toast(errorMessage(err), "error");
	}
};

// ---------- Project files ----------
// Downloads the document (in project mode the whole project file, named after the project).
S.saveProject = () => {
	const project = currentProjectFile();
	const name = projectState.getSnapshot().name ?? designName();
	S.download(`${slug(name)}.studio.json`, JSON.stringify(project, null, 2), "application/json");
	S.toast("Project saved to your downloads");
};

S.openProject = async () => {
	const [file] = await S.pickFiles(".json,.html,.htm,application/json,text/html");
	if (!file) return;
	try {
		const text = await file.text();
		let html: string;
		if (/\.json$/i.test(file.name) || text.trim().startsWith("{")) {
			const project = parseProjectFile(JSON.parse(text));
			const pages = project.pages.length;
			const artboards = project.pages.reduce((n, p) => n + p.artboards.length, 0);
			if (artboards > 1) S.toast(`This project has ${artboards} artboards on ${pages} page(s); the studio opens the first one.`, "warn");
			html = primaryArtboard(project).html;
		} else {
			const ab = new DOMParser().parseFromString(text, "text/html").getElementById("artboard");
			if (!ab) throw new Error('No element with id="artboard" was found in that HTML file.');
			html = ab.outerHTML;
		}
		// In a project the opened file replaces the project's design as one undo step (and is saved there).
		if (isProjectMode()) S.replaceDocument(html);
		else S.loadDocument(html);
		S.toast(`Opened ${file.name}`);
	} catch (err) {
		S.toast(errorMessage(err), "error");
	}
};

// ---------- HTML export ----------
S.buildExportHTML = () => {
	const clone = S.cleanClone(S.artboard);
	for (const n of clone.querySelectorAll("[data-locked]")) n.removeAttribute("data-locked");
	const fonts = S.usedGoogleFonts(clone);
	const links = fonts.length
		? '  <link rel="preconnect" href="https://fonts.googleapis.com">\n' +
			'  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
			fonts.map((f) => `  <link href="${S.fontUrl(f)}" rel="stylesheet">\n`).join("")
		: "";
	const css = S.ARTBOARD_BASE_CSS.split("\n")
		.map((l) => `    ${l}`)
		.join("\n");
	// The artboard markup is not re-indented: text layers use white-space: pre, so indentation would show.
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${S.escapeHtml(designName())}</title>
${links}  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { min-height: 100vh; display: grid; place-items: center; background: #f2f2f2; }
${css}
  </style>
</head>
<body>
${S.serialize(clone)}
</body>
</html>
`;
};

// ---------- Image rendering & export ----------
// Inlines only the Google Fonts the design uses (latin subsets) so rendered images use the right fonts.
// Each family is fetched once per page load; the agent renders often.
const fontCache = new Map<string, Promise<string>>();
const embedFamily = async (family: string) => {
	const text = await (await fetch(S.fontUrl(family))).text();
	const blocks = text.split(/(?=\/\*\s*[\w-]+\s*\*\/)/).filter((b) => /\/\*\s*latin(-ext)?\s*\*\//.test(b) || !b.includes("/*"));
	let css = "";
	for (let block of blocks) {
		for (const [, url] of block.matchAll(/url\((https:[^)]+)\)/g)) {
			block = block.replace(url, await S.readAsDataURL(await (await fetch(url)).blob()));
		}
		css += `${block}\n`;
	}
	return css;
};
async function fontEmbedCSS(root: Element) {
	const parts = await Promise.all(
		S.usedGoogleFonts(root).map((family) => {
			let css = fontCache.get(family);
			if (!css) {
				css = embedFamily(family).catch((err: unknown) => {
					console.warn(`Couldn't embed font ${family}`, err);
					fontCache.delete(family);
					return "";
				});
				fontCache.set(family, css);
			}
			return css;
		}),
	);
	return parts.join("");
}

const ARTBOARD_RENDER_STYLE: Partial<CSSStyleDeclaration> = { transform: "none", boxShadow: "none", outline: "none" };

S.renderArtboardCanvas = async (pixelRatio, filter) => {
	S.finishTextEdit();
	await document.fonts.ready;
	return toCanvas(S.artboard, {
		pixelRatio,
		fontEmbedCSS: await fontEmbedCSS(S.artboard),
		style: ARTBOARD_RENDER_STYLE,
		...(filter ? { filter } : {}),
	});
};

S.renderThumbnail = async (maxSide) => {
	// Rendering ends text editing (see renderArtboardCanvas): wait until the user is done typing.
	if (S.editingText) return null;
	const { w, h } = S.artboardSize();
	if (!w || !h) return null;
	// The canvas truncates fractional sizes, so the longest side never exceeds maxSide.
	const canvas = await S.renderArtboardCanvas(maxSide / Math.max(w, h));
	const { promise, resolve, reject } = Promise.withResolvers<Blob>();
	canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The thumbnail couldn't be encoded."))), "image/png");
	return promise;
};

S.exportImage = async ({ format, scale, scope }) => {
	S.finishTextEdit();
	const sel = S.getSelection();
	const node = scope === "selection" && sel.length === 1 ? sel[0] : S.artboard;
	const style: Partial<CSSStyleDeclaration> =
		node === S.artboard ? ARTBOARD_RENDER_STYLE : { left: "0px", top: "0px", transform: "none", margin: "0" };
	const opts = {
		pixelRatio: format === "svg" ? 1 : scale,
		fontEmbedCSS: await fontEmbedCSS(node),
		style,
	};
	let url: string;
	if (format === "png") url = await toPng(node, opts);
	else if (format === "jpg") url = await toJpeg(node, { ...opts, quality: 0.95, backgroundColor: "#ffffff" });
	else url = await toSvg(node, opts);
	const base = node === S.artboard ? designName() : S.nameOf(node);
	S.download(`${slug(base)}${format !== "svg" && scale > 1 ? `@${scale}x` : ""}.${format}`, url);
};

S.openExportDialog = () => {
	const dlg = S.$<HTMLDialogElement>("#exportDialog");
	const sel = S.getSelection();
	const state: { format: ImageFormat | "html"; scale: number; scope: ExportScope } = { format: "png", scale: 2, scope: "artboard" };
	type State = typeof state;

	const radios = <K extends "format" | "scope">(
		name: K,
		options: [value: State[K], label: string, disabled?: boolean][],
		onPick?: () => void,
	) =>
		S.h(
			"div",
			{ class: "radio-row" },
			options.map(([value, label, disabled]) =>
				S.h(
					"label",
					{ class: `radio${disabled ? " disabled" : ""}` },
					S.h("input", {
						type: "radio",
						name,
						value,
						checked: state[name] === value,
						disabled,
						onchange: () => {
							state[name] = value;
							onPick?.();
						},
					}),
					S.h("span", {}, label),
				),
			),
		);

	const scaleSel = S.h(
		"select",
		{
			value: "2",
			onchange: (e: Event) => {
				if (e.target instanceof HTMLSelectElement) state.scale = Number(e.target.value);
			},
		},
		[1, 2, 3, 4].map((n) => S.h("option", { value: String(n) }, `${n}×`)),
	);
	const scopeRow = radios("scope", [
		["artboard", "Whole artboard"],
		["selection", sel.length === 1 ? `Selected layer: ${S.nameOf(sel[0])}` : "Selected layer (select exactly one)", sel.length !== 1],
	]);
	const sync = () => {
		scaleSel.disabled = state.format === "svg" || state.format === "html";
		for (const i of scopeRow.querySelectorAll("input"))
			i.disabled = state.format === "html" || (i.value === "selection" && sel.length !== 1);
		if (state.format === "html") {
			state.scope = "artboard";
			const artboardRadio = scopeRow.querySelector<HTMLInputElement>('input[value="artboard"]');
			if (artboardRadio) artboardRadio.checked = true;
		}
	};

	const exportBtn = S.h("button", { class: "btn primary", type: "button" }, "Export");
	exportBtn.addEventListener("click", async () => {
		exportBtn.disabled = true;
		exportBtn.textContent = "Exporting…";
		try {
			if (state.format === "html") S.download(`${slug(designName())}.html`, S.buildExportHTML(), "text/html");
			else await S.exportImage({ ...state, format: state.format });
			dlg.close();
			S.toast("Export finished: check your downloads");
		} catch (err) {
			console.error(err);
			S.toast(`Export failed: ${(err instanceof Error && err.message) || String(err)}`, "error");
		} finally {
			exportBtn.disabled = false;
			exportBtn.textContent = "Export";
		}
	});

	dlg.replaceChildren(
		S.h(
			"div",
			{ class: "dialog-body" },
			S.h("h2", {}, "Export"),
			S.h(
				"div",
				{ class: "dlg-field" },
				S.h("span", {}, "Format"),
				radios(
					"format",
					[
						["png", "PNG"],
						["jpg", "JPG"],
						["svg", "SVG"],
						["html", "HTML page"],
					],
					sync,
				),
			),
			S.h("div", { class: "dlg-field" }, S.h("span", {}, "Scale"), scaleSel),
			S.h("div", { class: "dlg-field" }, S.h("span", {}, "What"), scopeRow),
			S.h(
				"p",
				{ class: "hint" },
				"HTML exports a standalone web page with fonts linked. Images are rendered in your browser and embed the fonts you used.",
			),
			S.h(
				"div",
				{ class: "dlg-actions" },
				S.h("button", { class: "btn", type: "button", onclick: () => dlg.close() }, "Cancel"),
				exportBtn,
			),
		),
	);
	sync();
	dlg.showModal();
};
