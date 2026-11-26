/* Design Studio: readable HTML for the code panel and exports (one CSS declaration per line). */
import { type Layer, S } from "./core";

declare module "./core" {
	interface Studio {
		/** Serializes an element; containers where whitespace can't affect rendering are pretty-printed. */
		serialize(el: Element, indent?: string): string;
		serializeLayers(els: Layer[]): string;
		serializeArtboard(): string;
		/** Parses code typed into the element editor into layer elements; throws with a readable message. */
		parseLayersCode(code: string): Layer[];
	}
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const SKIP_ATTRS = new Set(["contenteditable", "spellcheck"]);
const ATTR_ORDER = ["id", "data-type", "data-name"];
const KEEP_EMPTY_VALUE = new Set(["alt", "value", "src", "href", "title", "class"]);

const rank = (name: string) => {
	const i = ATTR_ORDER.indexOf(name);
	return i >= 0 ? i : name === "style" ? 1000 : 100;
};

// Browsers normalize inline colors to rgb(); show them as hex, which is easier to read and edit.
const RGB = /rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/g;
const toHex = (_: string, r: string, g: string, b: string, a: string | undefined) =>
	S.color.css(S.color.toHex8(`rgba(${r}, ${g}, ${b}, ${a ?? 1})`));

const styleDecls = (value: string) => S.splitTopLevel(value, ";").map((d) => d.replace(/\s*:\s*/, ": ").replace(RGB, toHex));

const attrText = (a: Attr) => (a.value === "" && !KEEP_EMPTY_VALUE.has(a.name) ? a.name : `${a.name}="${S.escapeAttr(a.value)}"`);

function openTag(el: Element, indent: string) {
	const tag = el.localName;
	const attrs = [...el.attributes].filter((a) => !SKIP_ATTRS.has(a.name)).sort((a, b) => rank(a.name) - rank(b.name));
	const style = attrs.find((a) => a.name === "style");
	const decls = style ? styleDecls(style.value) : [];
	const inline = attrs.map((a) => (a.name === "style" ? `style="${S.escapeAttr(decls.map((d) => `${d};`).join(" "))}"` : attrText(a)));
	const oneLine = `<${tag}${inline.map((s) => ` ${s}`).join("")}>`;
	if (indent.length + oneLine.length <= 100 && decls.length <= 3) return oneLine;

	const lines = [`<${tag}`];
	for (const a of attrs) {
		if (a.name !== "style") {
			lines.push(`${indent}  ${attrText(a)}`);
			continue;
		}
		lines.push(`${indent}  style="`);
		for (const d of decls) lines.push(`${indent}    ${S.escapeAttr(d)};`);
		lines.push(`${indent}  "`);
	}
	lines.push(`${indent}>`);
	return lines.join("\n");
}

// Serializes an element. Only containers where whitespace can't affect rendering (artboard, groups,
// vector wrappers, SVG) are pretty-printed; everything else keeps its inner HTML verbatim.
S.serialize = (el, indent = "") => {
	const tag = el.localName;
	const open = openTag(el, indent);
	if (el.namespaceURI === HTML_NS && VOID.has(tag)) return open;

	const type = el instanceof HTMLElement || el instanceof SVGElement ? el.dataset.type : undefined;
	const prettyOk = el.id === "artboard" || type === "group" || type === "vector" || el.namespaceURI !== HTML_NS;
	const kids = [...el.childNodes];
	const hasText = kids.some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
	const structural = kids.filter((n): n is Element | Comment => n instanceof Element || n instanceof Comment);

	if (!prettyOk || hasText) return `${open}${el.innerHTML}</${tag}>`;
	if (!structural.length) {
		if (el.namespaceURI === HTML_NS) return `${open}</${tag}>`;
		return open.endsWith(`\n${indent}>`) ? `${open.slice(0, -1)}/>` : `${open.slice(0, -1)} />`;
	}
	const inner = `${indent}  `;
	const lines = [open];
	for (const n of structural) {
		lines.push(inner + (n instanceof Comment ? `<!--${n.textContent}-->` : S.serialize(n, inner)));
	}
	lines.push(`${indent}</${tag}>`);
	return lines.join("\n");
};

S.serializeLayers = (els) => els.map((el) => S.serialize(S.cleanClone(el))).join("\n\n");
S.serializeArtboard = () => S.serialize(S.cleanClone(S.artboard));

// Parses code typed into the element editor into layer elements.
S.parseLayersCode = (code) => {
	const frag = S.parseFragment(code);
	const stray = [...frag.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
	if (stray) throw new Error(`Text outside of an element: "${(stray.textContent ?? "").trim().slice(0, 40)}"`);
	const nodes: Layer[] = [];
	for (const n of frag.children) {
		if (!(n instanceof HTMLElement)) throw new Error(`<${n.localName}> must be wrapped in an HTML element (e.g. a <div>).`);
		nodes.push(n);
	}
	if (!nodes.length) throw new Error("No element found. The code must contain at least one HTML element.");
	for (const n of nodes) S.cleanWhitespace(n);
	return nodes;
};
