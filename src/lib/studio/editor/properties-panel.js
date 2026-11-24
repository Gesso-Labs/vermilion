/* Design Studio: properties panel. Every control reads from and writes to the selected elements' inline CSS. */
import { S } from "../engine/core";

let host;
let lastSelKey = "";
let gradStop = 0;
let radiusExpanded = false;
let layoutScale = null; // captured start state while editing W/H of a multi-selection

const sectionOpen = { adjust: false };

const BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
];
const WEIGHTS = [
  [100, "Thin"],
  [200, "Extra Light"],
  [300, "Light"],
  [400, "Regular"],
  [500, "Medium"],
  [600, "Semi Bold"],
  [700, "Bold"],
  [800, "Extra Bold"],
  [900, "Black"],
];
const PRESETS = [
  ["960x976", "Nike banner (960 × 976)"],
  ["1080x1080", "Instagram post (1080 × 1080)"],
  ["1080x1350", "Instagram portrait (1080 × 1350)"],
  ["1080x1920", "Story / Reel (1080 × 1920)"],
  ["1200x630", "Facebook / Open Graph (1200 × 630)"],
  ["1600x900", "X / Twitter post (1600 × 900)"],
  ["1280x720", "YouTube thumbnail (1280 × 720)"],
  ["1584x396", "LinkedIn banner (1584 × 396)"],
  ["1440x1024", "Desktop (1440 × 1024)"],
  ["393x852", "iPhone 15 (393 × 852)"],
  ["794x1123", "A4 at 96 dpi (794 × 1123)"],
];
const SERIF = new Set(["Georgia", "Times New Roman", "Playfair Display", "DM Serif Display"]);
const CURSIVE = new Set(["Pacifico", "Permanent Marker"]);
const fallbackFor = (f) => (SERIF.has(f) ? "serif" : CURSIVE.has(f) ? "cursive" : f === "Courier New" ? "monospace" : "sans-serif");

const fmt = (v) => String(S.round(v, 2));

// Live preview while a control changes; commit records undo + autosave and rebuilds the panel.
const refresh = () => S.invalidate(["overlay", "code", "status"]);
const commit = () => {
  layoutScale = null;
  S.commit();
  render(true);
};

// ---------- Controls ----------
function section(id, title, content, extra) {
  const open = sectionOpen[id] ?? true;
  const head = S.h(
    "div",
    {
      class: "sec-head",
      onclick: () => {
        sectionOpen[id] = !open;
        render(true);
      },
    },
    S.icon(open ? "chevronDown" : "chevronRight", 12),
    S.h("span", { class: "sec-title" }, title),
    extra ? S.h("span", { class: "sec-extra", onclick: (e) => e.stopPropagation() }, extra) : null,
  );
  return S.h("section", { class: "sec" + (open ? "" : " closed") }, head, open ? S.h("div", { class: "sec-body" }, content) : null);
}

function numField({ key, label, value, step = 1, min = -Infinity, max = Infinity, suffix, onInput, title, disabled }) {
  const clampV = (v) => S.clamp(v, min, max);
  const input = S.h("input", { type: "number", step: "any", value: fmt(value), "data-key": key, disabled });
  const lab = S.h("span", { class: "num-label", title: title || `${label}: drag to adjust` }, label);
  input.addEventListener("input", () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) {
      onInput(clampV(v));
      refresh();
    }
  });
  input.addEventListener("change", commit);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const v = clampV((parseFloat(input.value) || 0) + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
      input.value = fmt(v);
      onInput(v);
      refresh();
      commit();
    }
  });
  lab.addEventListener("pointerdown", (e) => {
    if (disabled) return;
    e.preventDefault();
    lab.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const v0 = parseFloat(input.value) || 0;
    const move = (ev) => {
      const v = clampV(S.round(v0 + (ev.clientX - x0) * step * (ev.shiftKey ? 10 : 1), 2));
      input.value = fmt(v);
      onInput(v);
      refresh();
    };
    const up = () => {
      lab.removeEventListener("pointermove", move);
      lab.removeEventListener("pointerup", up);
      commit();
    };
    lab.addEventListener("pointermove", move);
    lab.addEventListener("pointerup", up);
  });
  return S.h(
    "label",
    { class: "num-field" + (disabled ? " disabled" : "") },
    lab,
    input,
    suffix ? S.h("span", { class: "suffix" }, suffix) : null,
  );
}

function colorField({ key, value, onInput }) {
  const cur = S.color.split(value);
  const swatch = S.h("input", { type: "color", value: cur.hex, "data-key": `${key}:swatch`, title: "Pick a color" });
  const hexIn = S.h("input", {
    type: "text",
    class: "hex",
    value: cur.hex.slice(1).toUpperCase(),
    "data-key": `${key}:hex`,
    spellcheck: "false",
    title: "Hex or any CSS color",
  });
  const alphaIn = S.h("input", {
    type: "number",
    class: "alpha",
    min: 0,
    max: 100,
    step: 1,
    value: Math.round(cur.alpha * 100),
    "data-key": `${key}:alpha`,
    title: "Opacity %",
  });
  const swatchWrap = S.h("span", { class: "swatch", style: { "--swatch": S.color.css(value) } }, swatch);
  const emit = () => {
    swatchWrap.style.setProperty("--swatch", S.color.join(cur.hex, cur.alpha));
    onInput(S.color.join(cur.hex, cur.alpha));
    refresh();
  };
  swatch.addEventListener("input", () => {
    cur.hex = swatch.value;
    hexIn.value = cur.hex.slice(1).toUpperCase();
    emit();
  });
  swatch.addEventListener("change", commit);
  // Typing "FF5500" passes through "FF55" (a valid #rgba); only explicit alpha forms may change opacity.
  let alphaAtFocus = cur.alpha;
  hexIn.addEventListener("focus", () => (alphaAtFocus = cur.alpha));
  hexIn.addEventListener("input", () => {
    const v = hexIn.value.trim();
    const isHex = /^[0-9a-f]{3,8}$/i.test(v);
    const c = (isHex && S.color.toHex8(`#${v}`)) || S.color.toHex8(v);
    if (!c) return;
    const s = S.color.split(c);
    cur.hex = s.hex;
    cur.alpha = !isHex || v.length === 8 ? s.alpha : alphaAtFocus;
    swatch.value = s.hex;
    alphaIn.value = Math.round(cur.alpha * 100);
    emit();
  });
  hexIn.addEventListener("change", commit);
  hexIn.addEventListener("keydown", (e) => e.key === "Enter" && hexIn.blur());
  alphaIn.addEventListener("input", () => {
    const v = parseFloat(alphaIn.value);
    if (!Number.isFinite(v)) return;
    cur.alpha = S.clamp(v, 0, 100) / 100;
    emit();
  });
  alphaIn.addEventListener("change", commit);
  alphaIn.addEventListener("keydown", (e) => e.key === "Enter" && alphaIn.blur());
  return S.h("div", { class: "color-field" }, swatchWrap, hexIn, alphaIn, S.h("span", { class: "suffix" }, "%"));
}

function selectField({ key, value, options, onChange, title }) {
  const sel = S.h(
    "select",
    { "data-key": key, title, value: String(value) },
    options.map(([v, label]) => S.h("option", { value: String(v) }, label)),
  );
  sel.addEventListener("change", () => {
    onChange(sel.value);
    commit();
  });
  return sel;
}

function segmented(options, onPick) {
  return S.h(
    "div",
    { class: "segmented" },
    options.map((o) =>
      S.h(
        "button",
        {
          class: "seg-btn" + (o.active ? " active" : ""),
          title: o.title,
          disabled: o.disabled,
          onclick: () => {
            onPick(o.value);
            commit();
          },
        },
        o.icon ? S.icon(o.icon, 15) : o.label,
      ),
    ),
  );
}

function checkbox({ label, checked, onChange, title }) {
  const input = S.h("input", { type: "checkbox", checked, title });
  input.addEventListener("change", () => {
    onChange(input.checked);
    commit();
  });
  return S.h("label", { class: "check", title }, input, S.h("span", {}, label));
}

const row = (...children) => S.h("div", { class: "row" }, ...children);
const field = (label, control) => S.h("div", { class: "field" }, S.h("span", { class: "field-label" }, label), control);
const iconBtn = (icon, title, onClick, opts = {}) =>
  S.h("button", { class: "icon-btn" + (opts.active ? " active" : ""), title, disabled: opts.disabled, onclick: onClick }, S.icon(icon, 15));

// ---------- Paint editor ----------
function convertPaint(p, type) {
  const base = p.color ?? p.stops?.[0]?.color ?? "#d9d9d9ff";
  if (type === "solid") return { type, color: base };
  if (type === "none") return { type };
  const other = base.startsWith("#ffffff") ? "#000000ff" : "#ffffffff";
  return {
    type,
    angle: p.angle ?? 180,
    shape: p.shape ?? "circle",
    stops: p.stops
      ? structuredClone(p.stops)
      : [
          { color: base, pos: 0 },
          { color: other, pos: 100 },
        ],
  };
}

function paintEditor({ key, paint, allowGradient = true, allowNone = true, onInput }) {
  const p = structuredClone(paint);
  const types = [["solid", "Solid"]];
  if (allowGradient) types.push(["linear", "Linear gradient"], ["radial", "Radial gradient"]);
  if (allowNone) types.push(["none", "None"]);
  if (p.type === "custom") types.push(["custom", "Custom CSS"]);
  const parts = [
    selectField({
      key: `${key}:type`,
      value: p.type,
      options: types,
      onChange: (t) => {
        gradStop = 0;
        onInput(convertPaint(p, t));
      },
    }),
  ];
  if (p.type === "solid") {
    parts.push(colorField({ key: `${key}:color`, value: p.color, onInput: (c) => onInput({ ...p, color: c }) }));
  } else if (p.type === "linear" || p.type === "radial") {
    parts.push(gradientEditor(key, p, onInput));
  } else if (p.type === "custom") {
    parts.push(
      S.h(
        "p",
        { class: "hint" },
        "This fill uses CSS the visual editor can't change (for example an image or several layers). Edit it in the code panel.",
      ),
    );
  }
  return S.h("div", { class: "paint-editor" }, parts);
}

function gradientEditor(key, p, onInput) {
  if (gradStop >= p.stops.length) gradStop = 0;
  const sortedCss = () =>
    [...p.stops]
      .sort((a, b) => a.pos - b.pos)
      .map((s) => `${S.color.css(s.color)} ${s.pos}%`)
      .join(", ");
  const preview = S.h("div", { class: "grad-preview" });
  const bar = S.h("div", { class: "grad-bar", title: "Click to add a color stop, drag stops to move them" }, preview);
  const paint = () => {
    preview.style.backgroundImage = `linear-gradient(90deg, ${sortedCss()}), var(--checker)`;
  };
  paint();

  p.stops.forEach((stop, i) => {
    const marker = S.h("div", {
      class: "grad-stop" + (i === gradStop ? " active" : ""),
      style: { left: `${stop.pos}%`, "--swatch": S.color.css(stop.color) },
    });
    marker.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      gradStop = i;
      for (const m of bar.querySelectorAll(".grad-stop")) m.classList.toggle("active", m === marker);
      marker.setPointerCapture(e.pointerId);
      const rect = bar.getBoundingClientRect();
      let moved = false;
      const move = (ev) => {
        moved = true;
        stop.pos = S.round(S.clamp(((ev.clientX - rect.left) / rect.width) * 100, 0, 100), 1);
        marker.style.left = `${stop.pos}%`;
        paint();
        onInput(structuredClone(p));
        refresh();
      };
      const up = () => {
        marker.removeEventListener("pointermove", move);
        marker.removeEventListener("pointerup", up);
        if (moved) commit();
        else render(true);
      };
      marker.addEventListener("pointermove", move);
      marker.addEventListener("pointerup", up);
    });
    bar.append(marker);
  });

  bar.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".grad-stop")) return;
    const rect = bar.getBoundingClientRect();
    const pos = S.round(S.clamp(((e.clientX - rect.left) / rect.width) * 100, 0, 100), 1);
    const nearest = [...p.stops].sort((a, b) => Math.abs(a.pos - pos) - Math.abs(b.pos - pos))[0];
    p.stops.push({ color: nearest.color, pos });
    gradStop = p.stops.length - 1;
    onInput(structuredClone(p));
    commit();
  });

  const stop = p.stops[gradStop];
  const controls = [
    bar,
    row(
      colorField({
        key: `${key}:stop${gradStop}`,
        value: stop.color,
        onInput: (c) => {
          stop.color = c;
          paint();
          onInput(structuredClone(p));
        },
      }),
    ),
    row(
      numField({
        key: `${key}:stoppos`,
        label: "Stop",
        value: stop.pos,
        min: 0,
        max: 100,
        suffix: "%",
        onInput: (v) => {
          stop.pos = v;
          onInput(structuredClone(p));
        },
      }),
      iconBtn(
        "trash",
        "Remove this stop",
        () => {
          p.stops.splice(gradStop, 1);
          gradStop = 0;
          onInput(structuredClone(p));
          commit();
        },
        { disabled: p.stops.length <= 2 },
      ),
    ),
  ];
  if (p.type === "linear") {
    controls.push(
      row(
        numField({
          key: `${key}:angle`,
          label: "Angle",
          value: p.angle,
          suffix: "°",
          onInput: (v) => {
            p.angle = v;
            onInput(structuredClone(p));
          },
        }),
      ),
    );
  } else {
    const shapes = [
      "circle",
      "ellipse",
      "circle at top",
      "circle at bottom",
      "circle at left",
      "circle at right",
      "circle at top left",
      "circle at bottom right",
    ];
    if (!shapes.includes(p.shape)) shapes.push(p.shape);
    controls.push(
      field(
        "Shape",
        selectField({
          key: `${key}:shape`,
          value: p.shape,
          options: shapes.map((s) => [s, s]),
          onChange: (v) => onInput({ ...structuredClone(p), shape: v }),
        }),
      ),
    );
  }
  return S.h("div", { class: "grad-editor" }, controls);
}

// ---------- Sections for a selection ----------
function header(els) {
  if (els.length > 1) return S.h("div", { class: "props-header" }, S.icon("group", 16), S.h("strong", {}, `${els.length} layers`));
  const el = els[0];
  const name = S.h("input", { type: "text", class: "name-input", value: S.nameOf(el), "data-key": "name", title: "Layer name" });
  name.addEventListener("input", () => {
    el.dataset.name = name.value;
    S.invalidate(["layers", "code"]);
  });
  name.addEventListener("change", commit);
  name.addEventListener("keydown", (e) => e.key === "Enter" && name.blur());
  return S.h("div", { class: "props-header" }, S.h("span", { class: "type-badge" }, S.TYPE_LABELS[S.typeOf(el)] || "Layer"), name);
}

function alignSection(els) {
  const single = els.length === 1;
  const a = (mode, icon, title) =>
    iconBtn(icon, title + (single ? " (to parent)" : " (to selection)"), () => {
      S.alignLayers(els, mode);
      commit();
    });
  return S.h(
    "div",
    { class: "align-bar" },
    a("left", "alignLeft", "Align left"),
    a("hcenter", "alignHCenter", "Align horizontal centers"),
    a("right", "alignRight", "Align right"),
    a("top", "alignTop", "Align top"),
    a("vmiddle", "alignVMiddle", "Align vertical centers"),
    a("bottom", "alignBottom", "Align bottom"),
    iconBtn(
      "distH",
      "Distribute horizontal spacing",
      () => {
        S.distributeLayers(els, "h");
        commit();
      },
      { disabled: els.length < 3 },
    ),
    iconBtn(
      "distV",
      "Distribute vertical spacing",
      () => {
        S.distributeLayers(els, "v");
        commit();
      },
      { disabled: els.length < 3 },
    ),
  );
}

function layoutSection(els) {
  const constrain = S.settings.constrain;
  const constrainBtn = iconBtn(
    "link",
    constrain ? "Proportions locked" : "Lock proportions",
    () => {
      S.settings.constrain = !S.settings.constrain;
      S.saveSettings();
      render(true);
    },
    { active: constrain },
  );

  if (els.length > 1) {
    const b = S.selectionBounds(els) || { x: 0, y: 0, w: 0, h: 0 };
    const ensureScale = () => (layoutScale ||= { starts: S.captureStarts(els), b: S.selectionBounds(els) });
    return section("layout", "Layout", [
      row(
        numField({
          key: "x",
          label: "X",
          value: b.x,
          onInput: (v) => {
            const cur = S.selectionBounds(els);
            for (const el of S.topmostOnly(els)) S.moveBy(el, v - cur.x, 0);
          },
        }),
        numField({
          key: "y",
          label: "Y",
          value: b.y,
          onInput: (v) => {
            const cur = S.selectionBounds(els);
            for (const el of S.topmostOnly(els)) S.moveBy(el, 0, v - cur.y);
          },
        }),
      ),
      row(
        numField({
          key: "w",
          label: "W",
          value: b.w,
          min: 1,
          onInput: (v) => {
            const s = ensureScale();
            const sx = v / s.b.w;
            S.applyScale(s.starts, { x: s.b.x, y: s.b.y }, sx, S.settings.constrain ? sx : 1);
          },
        }),
        numField({
          key: "h",
          label: "H",
          value: b.h,
          min: 1,
          onInput: (v) => {
            const s = ensureScale();
            const sy = v / s.b.h;
            S.applyScale(s.starts, { x: s.b.x, y: s.b.y }, S.settings.constrain ? sy : 1, sy);
          },
        }),
        constrainBtn,
      ),
      row(
        iconBtn("flipH", "Flip horizontal (Shift+H)", () => {
          S.flipLayers(els, "h");
          commit();
        }),
        iconBtn("flipV", "Flip vertical (Shift+V)", () => {
          S.flipLayers(els, "v");
          commit();
        }),
      ),
    ]);
  }

  const el = els[0];
  const type = S.typeOf(el);
  const g = S.getGeom(el);
  const isText = type === "text";
  const setW = (v) => {
    const cur = S.getGeom(el);
    if (isText) {
      S.setTextWidth(el, v);
      return;
    }
    const h = S.settings.constrain ? (cur.h * v) / cur.w : cur.h;
    if (type === "group") S.scaleContents(el, v / cur.w, h / cur.h);
    S.setGeom(el, { w: v, h });
  };
  const setH = (v) => {
    const cur = S.getGeom(el);
    const w = S.settings.constrain ? (cur.w * v) / cur.h : cur.w;
    if (type === "group") S.scaleContents(el, w / cur.w, v / cur.h);
    S.setGeom(el, { w, h: v });
  };
  const rows = [
    row(
      numField({ key: "x", label: "X", value: g.x, onInput: (v) => S.setGeom(el, { x: v }) }),
      numField({ key: "y", label: "Y", value: g.y, onInput: (v) => S.setGeom(el, { y: v }) }),
    ),
    row(
      numField({ key: "w", label: "W", value: g.w, min: 1, onInput: setW }),
      numField({
        key: "h",
        label: "H",
        value: g.h,
        min: type === "line" ? 0.5 : 1,
        onInput: setH,
        disabled: isText,
        title: isText ? "Text height follows its content" : undefined,
      }),
      constrainBtn,
    ),
    row(
      numField({ key: "rot", label: "°", value: g.rot, title: "Rotation: drag to adjust", onInput: (v) => S.setGeom(el, { rot: v }) }),
      iconBtn(
        "flipH",
        "Flip horizontal (Shift+H)",
        () => {
          S.flipLayers(els, "h");
          commit();
        },
        { active: g.sx < 0 },
      ),
      iconBtn(
        "flipV",
        "Flip vertical (Shift+V)",
        () => {
          S.flipLayers(els, "v");
          commit();
        },
        { active: g.sy < 0 },
      ),
    ),
  ];
  if (isText) {
    rows.push(
      checkbox({
        label: "Auto width",
        checked: S.isTextAuto(el),
        title: "Auto width grows with the text; fixed width wraps lines",
        onChange: (on) => S.setTextWidth(el, on ? null : S.getGeom(el).w),
      }),
    );
  }
  if (type === "group") {
    rows.push(
      checkbox({
        label: "Clip content",
        checked: el.style.overflow === "hidden",
        onChange: (on) => (on ? (el.style.overflow = "hidden") : el.style.removeProperty("overflow")),
      }),
    );
  }
  return section("layout", "Layout", rows);
}

function layerSection(els) {
  const first = els[0];
  const opacity = first.style.opacity === "" ? 100 : parseFloat(first.style.opacity) * 100;
  return section("layer", "Layer", [
    row(
      numField({
        key: "opacity",
        label: "Opacity",
        value: opacity,
        min: 0,
        max: 100,
        suffix: "%",
        onInput: (v) => els.forEach((el) => (v >= 100 ? el.style.removeProperty("opacity") : (el.style.opacity = S.round(v / 100, 3)))),
      }),
    ),
    field(
      "Blend",
      selectField({
        key: "blend",
        value: first.style.mixBlendMode || "normal",
        options: BLEND_MODES.map((m) => [m, m[0].toUpperCase() + m.slice(1).replace("-", " ")]),
        onChange: (v) => els.forEach((el) => (v === "normal" ? el.style.removeProperty("mix-blend-mode") : (el.style.mixBlendMode = v))),
      }),
    ),
  ]);
}

const readFontSize = (el) => parseFloat(getComputedStyle(el).fontSize) || 16;
const readLineHeight = (el) => {
  const v = el.style.lineHeight;
  if (!v || v === "normal") return 1.2;
  if (v.endsWith("px")) return parseFloat(v) / readFontSize(el);
  if (v.endsWith("%")) return parseFloat(v) / 100;
  return parseFloat(v) || 1.2;
};
const readLetterSpacing = (el) => {
  const v = el.style.letterSpacing;
  if (!v || v === "normal") return 0;
  return v.endsWith("em") ? parseFloat(v) * readFontSize(el) : parseFloat(v) || 0;
};

function textSection(els) {
  const el = els[0];
  const each = (fn) => (v) => els.forEach((e) => fn(e, v));
  const family = S.primaryFont(el.style.fontFamily || getComputedStyle(el).fontFamily);
  const families = S.FONTS.map((f) => f.name);
  if (family && !families.includes(family)) families.unshift(family);
  const weight = parseInt(el.style.fontWeight || getComputedStyle(el).fontWeight, 10) || 400;
  const deco = (el.style.textDecorationLine || el.style.textDecoration || "").split(/\s+/);
  const toggleDeco = (token) =>
    each((e) => {
      const set = new Set((e.style.textDecorationLine || "").split(/\s+/).filter((t) => t && t !== "none"));
      if (set.has(token)) set.delete(token);
      else set.add(token);
      e.style.removeProperty("text-decoration");
      if (set.size) e.style.textDecorationLine = [...set].join(" ");
    });
  const align = el.style.textAlign || "left";

  const content = [];
  if (els.length === 1) {
    const ta = S.h("textarea", { rows: 3, "data-key": "text", value: el.textContent, spellcheck: "false" });
    ta.addEventListener("input", () => {
      el.textContent = ta.value;
      refresh();
    });
    ta.addEventListener("change", commit);
    content.push(ta);
  }
  content.push(
    field(
      "Font",
      selectField({
        key: "font",
        value: family,
        options: families.map((f) => [f, f]),
        onChange: each((e, v) => (e.style.fontFamily = `'${v}', ${fallbackFor(v)}`)),
      }),
    ),
    field(
      "Weight",
      selectField({
        key: "weight",
        value: Math.round(weight / 100) * 100,
        options: WEIGHTS.map(([v, l]) => [v, `${l} (${v})`]),
        onChange: each((e, v) => (e.style.fontWeight = v)),
      }),
    ),
    row(
      numField({
        key: "size",
        label: "Size",
        value: readFontSize(el),
        min: 1,
        suffix: "px",
        onInput: each((e, v) => (e.style.fontSize = S.px(v))),
      }),
      numField({
        key: "lh",
        label: "Line",
        title: "Line height (× font size): drag to adjust",
        value: readLineHeight(el),
        step: 0.01,
        min: 0.1,
        onInput: each((e, v) => (e.style.lineHeight = S.round(v, 3))),
      }),
    ),
    row(
      numField({
        key: "ls",
        label: "Letter",
        title: "Letter spacing in px: drag to adjust",
        value: readLetterSpacing(el),
        step: 0.1,
        suffix: "px",
        onInput: each((e, v) => (e.style.letterSpacing = S.px(v))),
      }),
    ),
    row(
      segmented(
        [
          { value: "left", icon: "textLeft", title: "Align left", active: align === "left" || align === "start" },
          { value: "center", icon: "textCenter", title: "Align center", active: align === "center" },
          { value: "right", icon: "textRight", title: "Align right", active: align === "right" || align === "end" },
          { value: "justify", icon: "textJustify", title: "Justify", active: align === "justify" },
        ],
        each((e, v) => (v === "left" ? e.style.removeProperty("text-align") : (e.style.textAlign = v))),
      ),
      segmented(
        [
          { value: "italic", icon: "italic", title: "Italic", active: el.style.fontStyle === "italic" },
          { value: "underline", icon: "underline", title: "Underline", active: deco.includes("underline") },
          { value: "line-through", icon: "strike", title: "Strikethrough", active: deco.includes("line-through") },
        ],
        (v) => {
          if (v === "italic")
            each((e) => (e.style.fontStyle === "italic" ? e.style.removeProperty("font-style") : (e.style.fontStyle = "italic")))();
          else toggleDeco(v)();
        },
      ),
    ),
    field(
      "Case",
      selectField({
        key: "transform",
        value: el.style.textTransform || "none",
        options: [
          ["none", "As typed"],
          ["uppercase", "UPPERCASE"],
          ["lowercase", "lowercase"],
          ["capitalize", "Capitalize Words"],
        ],
        onChange: each((e, v) => (v === "none" ? e.style.removeProperty("text-transform") : (e.style.textTransform = v))),
      }),
    ),
  );
  return section("text", "Text", content);
}

function imageSection(els) {
  const el = els[0];
  const content = [
    S.h("div", { class: "img-preview" }, S.h("img", { src: el.src, alt: "" })),
    row(S.h("button", { class: "btn", onclick: () => S.replaceImage(el) }, S.icon("upload", 14), "Replace image…")),
    field(
      "Fit",
      selectField({
        key: "fit",
        value: el.style.objectFit || "fill",
        options: [
          ["cover", "Fill (crop)"],
          ["contain", "Fit (letterbox)"],
          ["fill", "Stretch"],
          ["none", "Original size"],
          ["scale-down", "Scale down"],
        ],
        onChange: (v) => els.forEach((e) => (e.style.objectFit = v)),
      }),
    ),
  ];
  if (els.length === 1) {
    const alt = S.h("input", { type: "text", value: el.alt, "data-key": "alt", placeholder: "Describe the image" });
    alt.addEventListener("input", () => {
      el.alt = alt.value;
      refresh();
    });
    alt.addEventListener("change", commit);
    content.push(field("Alt text", alt));
  }
  return section("image", "Image", content);
}

function fillSection(els) {
  const first = els[0];
  const vectorOnly = els.some((e) => S.paintTarget(e) === "vector");
  return section("fill", "Fill", [
    paintEditor({
      key: "fill",
      paint: S.readPaint(first, S.paintTarget(first)),
      allowGradient: !vectorOnly,
      allowNone: !vectorOnly,
      onInput: (p) => els.forEach((e) => S.writePaint(e, S.paintTarget(e), p)),
    }),
  ]);
}

function strokeSection(els) {
  const first = els[0];
  const kind = S.strokeKind(first);
  const s = S.readStroke(first, kind);
  const write = (patch) => els.forEach((e) => S.writeStroke(e, S.strokeKind(e), { ...S.readStroke(e, S.strokeKind(e)), ...patch }));
  const toggle = iconBtn(s.enabled ? "minus" : "plus", s.enabled ? "Remove stroke" : "Add stroke", () => {
    write({ enabled: !s.enabled, width: s.enabled ? s.width : Math.max(1, s.width) });
    commit();
  });
  const content = s.enabled
    ? [
        colorField({ key: "stroke:color", value: s.color, onInput: (c) => write({ color: c }) }),
        row(
          numField({
            key: "stroke:w",
            label: "Width",
            value: s.width,
            min: 0,
            step: 0.5,
            suffix: "px",
            onInput: (v) => write({ width: v }),
          }),
          kind === "box"
            ? selectField({
                key: "stroke:style",
                value: s.style,
                options: [
                  ["solid", "Solid"],
                  ["dashed", "Dashed"],
                  ["dotted", "Dotted"],
                  ["double", "Double"],
                ],
                onChange: (v) => write({ style: v }),
              })
            : null,
        ),
        kind === "box" ? S.h("p", { class: "hint" }, "Strokes are drawn inside the layer's box.") : null,
      ]
    : [S.h("p", { class: "hint" }, "No stroke. Click + to add one.")];
  return section("stroke", "Stroke", content, toggle);
}

function radiusSection(els) {
  const first = els[0];
  const radii = S.readRadius(first);
  if (!radii) {
    return section("radius", "Corner radius", [
      S.h("p", { class: "hint" }, `Uses "${first.style.borderRadius}", which only the code panel can edit.`),
      S.h(
        "button",
        {
          class: "btn",
          onclick: () => {
            els.forEach((e) => S.writeRadius(e, [0, 0, 0, 0]));
            commit();
          },
        },
        "Reset to 0px",
      ),
    ]);
  }
  const uniform = radii.every((r) => r === radii[0]);
  const expanded = radiusExpanded || !uniform;
  const setAll = (v) => els.forEach((e) => S.writeRadius(e, [v, v, v, v]));
  const setCorner = (i) => (v) =>
    els.forEach((e) => {
      const r = S.readRadius(e) || [0, 0, 0, 0];
      r[i] = v;
      S.writeRadius(e, r);
    });
  const toggle = iconBtn(
    "rect",
    expanded ? "Same radius for all corners" : "Independent corners",
    () => {
      radiusExpanded = !expanded;
      if (!radiusExpanded) setAll(radii[0]);
      commit();
    },
    { active: expanded },
  );
  const content = expanded
    ? [
        row(
          numField({ key: "r0", label: "↖", value: radii[0], min: 0, onInput: setCorner(0) }),
          numField({ key: "r1", label: "↗", value: radii[1], min: 0, onInput: setCorner(1) }),
        ),
        row(
          numField({ key: "r3", label: "↙", value: radii[3], min: 0, onInput: setCorner(3) }),
          numField({ key: "r2", label: "↘", value: radii[2], min: 0, onInput: setCorner(2) }),
        ),
      ]
    : [row(numField({ key: "radius", label: "Radius", value: radii[0], min: 0, suffix: "px", onInput: setAll }))];
  return section("radius", "Corner radius", content, toggle);
}

function effectsSection(els) {
  const first = els[0];
  const kind = S.shadowKind(first);
  const shadows = S.readShadows(first, kind);
  const writeAll = (list) => els.forEach((e) => S.writeShadows(e, S.shadowKind(e), list));
  const add = iconBtn("plus", "Add shadow", () => {
    writeAll([...shadows, { x: 0, y: 8, blur: 24, spread: 0, color: "#00000040", inset: false }]);
    commit();
  });
  const content = [];
  shadows.forEach((sh, i) => {
    const update = (patch) => {
      Object.assign(sh, patch);
      writeAll(shadows);
    };
    content.push(
      S.h(
        "div",
        { class: "effect" },
        row(
          kind === "box"
            ? selectField({
                key: `sh${i}:type`,
                value: sh.inset ? "inner" : "drop",
                options: [
                  ["drop", "Drop shadow"],
                  ["inner", "Inner shadow"],
                ],
                onChange: (v) => update({ inset: v === "inner" }),
              })
            : S.h("span", { class: "effect-title" }, kind === "text" ? "Text shadow" : "Drop shadow"),
          iconBtn("trash", "Remove shadow", () => {
            shadows.splice(i, 1);
            writeAll(shadows);
            commit();
          }),
        ),
        row(
          numField({ key: `sh${i}:x`, label: "X", value: sh.x, onInput: (v) => update({ x: v }) }),
          numField({ key: `sh${i}:y`, label: "Y", value: sh.y, onInput: (v) => update({ y: v }) }),
        ),
        row(
          numField({ key: `sh${i}:blur`, label: "Blur", value: sh.blur, min: 0, onInput: (v) => update({ blur: v }) }),
          kind === "box"
            ? numField({ key: `sh${i}:spread`, label: "Spread", value: sh.spread, onInput: (v) => update({ spread: v }) })
            : null,
        ),
        colorField({ key: `sh${i}:color`, value: sh.color, onInput: (c) => update({ color: c }) }),
      ),
    );
  });

  const blur = S.readFilters(first).values.blur;
  content.push(
    row(
      numField({
        key: "layerblur",
        label: "Layer blur",
        value: blur,
        min: 0,
        suffix: "px",
        onInput: (v) =>
          els.forEach((e) => {
            const f = S.readFilters(e);
            f.values.blur = v;
            S.writeFilters(e, f);
          }),
      }),
    ),
  );
  if (kind === "box") {
    content.push(
      row(
        numField({
          key: "bgblur",
          label: "Backdrop blur",
          title: "Blurs whatever is behind this layer (use a semi-transparent fill)",
          value: S.readFilters(first, "backdrop").values.blur,
          min: 0,
          suffix: "px",
          onInput: (v) =>
            els.forEach((e) => {
              const f = S.readFilters(e, "backdrop");
              f.values.blur = v;
              S.writeFilters(e, f, "backdrop");
            }),
        }),
      ),
    );
  }
  return section("effects", "Effects", content, add);
}

function adjustSection(els) {
  const first = els[0];
  const f = S.readFilters(first);
  const content = Object.entries(S.FILTER_DEFS)
    .filter(([k]) => k !== "blur")
    .map(([k, d]) =>
      row(
        numField({
          key: `flt:${k}`,
          label: d.label,
          value: f.values[k],
          min: d.min,
          max: d.max,
          suffix: d.unit === "deg" ? "°" : d.unit,
          onInput: (v) =>
            els.forEach((e) => {
              const cur = S.readFilters(e);
              cur.values[k] = v;
              S.writeFilters(e, cur);
            }),
        }),
      ),
    );
  const reset = iconBtn("rotate", "Reset adjustments", () => {
    els.forEach((e) => {
      const cur = S.readFilters(e);
      for (const [k, d] of Object.entries(S.FILTER_DEFS)) if (k !== "blur") cur.values[k] = d.def;
      S.writeFilters(e, cur);
    });
    commit();
  });
  return section("adjust", "Adjustments", content, reset);
}

function selectionSections(els) {
  const types = els.map(S.typeOf);
  const every = (list) => types.every((t) => list.includes(t));
  const out = [header(els), alignSection(els), layoutSection(els), layerSection(els)];
  if (every(["text"])) out.push(textSection(els));
  if (every(["image"])) out.push(imageSection(els));
  if (every(["rect", "ellipse", "line", "text", "vector", "html"])) out.push(fillSection(els));
  if (every(["rect", "ellipse", "text", "vector", "html", "image"])) out.push(strokeSection(els));
  if (every(["rect", "image", "html"])) out.push(radiusSection(els));
  out.push(effectsSection(els), adjustSection(els));
  if (els.length === 1 && types[0] === "html") {
    out.push(
      section("htmlinfo", "HTML", [
        S.h("p", { class: "hint" }, "This layer holds custom HTML. Edit its content and styles in the code panel below."),
      ]),
    );
  }
  return out;
}

// ---------- Artboard (nothing selected) ----------
function artboardSections() {
  const ab = S.artboard;
  const { w, h } = S.artboardSize();
  const name = S.h("input", {
    type: "text",
    class: "name-input",
    value: ab.dataset.name || "",
    "data-key": "abname",
    placeholder: "Artboard name",
  });
  name.addEventListener("input", () => {
    ab.dataset.name = name.value;
    S.invalidate(["overlay", "code"]);
  });
  name.addEventListener("change", commit);
  name.addEventListener("keydown", (e) => e.key === "Enter" && name.blur());
  const sizeKey = `${Math.round(w)}x${Math.round(h)}`;
  const presets = [["", "Custom size"], ...PRESETS];
  const setSize = (nw, nh) => {
    ab.style.width = S.px(nw);
    ab.style.height = S.px(nh);
  };
  return [
    S.h("div", { class: "props-header" }, S.h("span", { class: "type-badge" }, "Artboard"), name),
    section("artboard", "Artboard", [
      selectField({
        key: "preset",
        value: PRESETS.some(([k]) => k === sizeKey) ? sizeKey : "",
        options: presets,
        onChange: (v) => {
          if (!v) return;
          const [pw, ph] = v.split("x").map(Number);
          setSize(pw, ph);
          requestAnimationFrame(() => S.zoomToFit());
        },
      }),
      row(
        numField({ key: "abw", label: "W", value: w, min: 1, onInput: (v) => setSize(v, S.artboardSize().h) }),
        numField({ key: "abh", label: "H", value: h, min: 1, onInput: (v) => setSize(S.artboardSize().w, v) }),
        iconBtn("rotate", "Swap width and height", () => {
          setSize(h, w);
          commit();
          requestAnimationFrame(() => S.zoomToFit());
        }),
      ),
      checkbox({
        label: "Clip content",
        checked: ab.style.overflow !== "visible",
        title: "Hide anything that sticks out of the artboard",
        onChange: (on) => (on ? ab.style.removeProperty("overflow") : (ab.style.overflow = "visible")),
      }),
    ]),
    section("background", "Background", [
      paintEditor({
        key: "abfill",
        paint: S.readPaint(ab, "bg"),
        onInput: (p) => S.writePaint(ab, "bg", p),
      }),
    ]),
    section("tips", "Tips", [
      S.h(
        "ul",
        { class: "tips" },
        S.h("li", {}, "Pick a tool in the top bar (R, O, L, T) and drag on the artboard."),
        S.h("li", {}, "Double-click text to edit it. Double-click a group to step inside."),
        S.h("li", {}, "Every layer is real HTML. Edit it in the code panel and the canvas updates."),
        S.h("li", {}, "Drop images onto the canvas, or paste them with Ctrl+V."),
        S.h("li", {}, "Press ? to see all keyboard shortcuts."),
      ),
    ]),
  ];
}

// ---------- Render ----------
function render(force = false) {
  const active = document.activeElement;
  if (!force && active && host.contains(active)) return; // don't rebuild under the user's cursor
  const focusKey = active && host.contains(active) ? active.dataset.key : null;
  const sel = S.getSelection();
  const key = sel.map((e) => e.id).join(",");
  if (key !== lastSelKey) {
    lastSelKey = key;
    gradStop = 0;
    layoutScale = null;
  }
  const scroll = host.scrollTop;
  host.replaceChildren(...(sel.length ? selectionSections(sel) : artboardSections()));
  host.scrollTop = scroll;
  if (focusKey) host.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

S.initPropsPanel = () => {
  host = S.$("#props");
  S.on("render", (parts) => {
    if (parts.has("props")) render();
  });
};
