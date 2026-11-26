/* Design Studio: images, project files, HTML/PNG/JPG/SVG export, clipboard helpers. */
import { toCanvas, toJpeg, toPng, toSvg } from "html-to-image";
import { S } from "../engine/core";

const slug = (s) =>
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
const loadImg = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file couldn't be read as an image."));
    img.src = src;
  });

// Large photos are downscaled (longest side `max`) so projects stay small enough to autosave.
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
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const out = type === "image/jpeg" ? "image/jpeg" : "image/png";
  return { src: c.toDataURL(out, 0.9), w: c.width, h: c.height };
};

const readImage = async (file) => S.prepareImage(await S.readAsDataURL(file));

S.importImages = async (files, at) => {
  const { w: aw, h: ah } = S.artboardSize();
  const center = at || { x: aw / 2, y: ah / 2 };
  const created = [];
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
      S.toast(err.message, "error");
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
    S.toast(err.message, "error");
  }
};

// ---------- Project files ----------
S.saveProject = () => {
  const data = { app: "design-studio", version: 1, savedAt: new Date().toISOString(), artboard: S.snapshot() };
  S.download(`${slug(designName())}.studio.json`, JSON.stringify(data, null, 2), "application/json");
  S.toast("Project saved to your downloads");
};

// Opens a saved .studio.json project, or an exported .html file (anything with an element id="artboard").
S.openProject = async () => {
  const [file] = await S.pickFiles(".json,.html,.htm,application/json,text/html");
  if (!file) return;
  try {
    const text = await file.text();
    let html;
    if (/\.json$/i.test(file.name) || text.trim().startsWith("{")) {
      const data = JSON.parse(text);
      if (!data.artboard) throw new Error("This JSON file isn't a Design Studio project.");
      html = data.artboard;
    } else {
      const ab = new DOMParser().parseFromString(text, "text/html").getElementById("artboard");
      if (!ab) throw new Error('No element with id="artboard" was found in that HTML file.');
      html = ab.outerHTML;
    }
    S.loadDocument(html);
    S.toast(`Opened ${file.name}`);
  } catch (err) {
    S.toast(err.message, "error");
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
const fontCache = new Map();
const embedFamily = async (family) => {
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
async function fontEmbedCSS(root) {
  const parts = await Promise.all(
    S.usedGoogleFonts(root).map((family) => {
      if (!fontCache.has(family)) {
        fontCache.set(
          family,
          embedFamily(family).catch((err) => {
            console.warn(`Couldn't embed font ${family}`, err);
            fontCache.delete(family);
            return "";
          }),
        );
      }
      return fontCache.get(family);
    }),
  );
  return parts.join("");
}

const ARTBOARD_RENDER_STYLE = { transform: "none", boxShadow: "none", outline: "none" };

// Renders the artboard to a canvas at `pixelRatio`; `filter(node)` returning false leaves a node out.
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

S.exportImage = async ({ format, scale, scope }) => {
  S.finishTextEdit();
  const sel = S.getSelection();
  const node = scope === "selection" && sel.length === 1 ? sel[0] : S.artboard;
  const opts = {
    pixelRatio: format === "svg" ? 1 : scale,
    fontEmbedCSS: await fontEmbedCSS(node),
    style: node === S.artboard ? ARTBOARD_RENDER_STYLE : { left: "0px", top: "0px", transform: "none", margin: "0" },
  };
  let url;
  if (format === "png") url = await toPng(node, opts);
  else if (format === "jpg") url = await toJpeg(node, { ...opts, quality: 0.95, backgroundColor: "#ffffff" });
  else url = await toSvg(node, opts);
  const base = node === S.artboard ? designName() : S.nameOf(node);
  S.download(`${slug(base)}${format !== "svg" && scale > 1 ? `@${scale}x` : ""}.${format}`, url);
};

S.openExportDialog = () => {
  const dlg = S.$("#exportDialog");
  const sel = S.getSelection();
  const state = { format: "png", scale: 2, scope: "artboard" };

  const radios = (name, options, onPick) =>
    S.h(
      "div",
      { class: "radio-row" },
      options.map(([value, label, disabled]) =>
        S.h(
          "label",
          { class: "radio" + (disabled ? " disabled" : "") },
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
    { value: "2", onchange: (e) => (state.scale = Number(e.target.value)) },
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
      scopeRow.querySelector('input[value="artboard"]').checked = true;
    }
  };

  const exportBtn = S.h("button", { class: "btn primary", type: "button" }, "Export");
  exportBtn.addEventListener("click", async () => {
    exportBtn.disabled = true;
    exportBtn.textContent = "Exporting…";
    try {
      if (state.format === "html") S.download(`${slug(designName())}.html`, S.buildExportHTML(), "text/html");
      else await S.exportImage(state);
      dlg.close();
      S.toast("Export finished: check your downloads");
    } catch (err) {
      console.error(err);
      S.toast(`Export failed: ${err.message || err}`, "error");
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
