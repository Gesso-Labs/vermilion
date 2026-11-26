/* Design Studio: reading and writing visual styles (fill, stroke, radius, shadows, filters) from inline CSS. */
import { S } from "./core";

// Which CSS properties a layer type uses for its fill / stroke / shadow.
S.paintTarget = (el) => {
  const t = S.typeOf(el);
  if (t === "text") return "text";
  if (t === "vector") return "vector";
  return "bg";
};
S.strokeKind = (el) => {
  const t = S.typeOf(el);
  if (t === "text") return "text";
  if (t === "vector") return "vector";
  return "box";
};
S.shadowKind = (el) => {
  const t = S.typeOf(el);
  if (t === "text") return "text";
  if (t === "vector" || t === "group") return "drop";
  return "box";
};

// ---------- Paint (solid / gradients) ----------
const TO_ANGLES = {
  "to top": 0,
  "to right": 90,
  "to bottom": 180,
  "to left": 270,
  "to top right": 45,
  "to right top": 45,
  "to bottom right": 135,
  "to right bottom": 135,
  "to bottom left": 225,
  "to left bottom": 225,
  "to top left": 315,
  "to left top": 315,
};

const parseStop = (s) => {
  const m = /^([\s\S]*?)(?:\s+(-?[\d.]+)%)?$/.exec(s.trim());
  const color = S.color.toHex8(m[1]);
  return color ? { color, pos: m[2] != null ? +m[2] : null } : null;
};

S.parseGradient = (str) => {
  const m = /^(linear|radial)-gradient\(([\s\S]*)\)$/.exec(String(str).trim());
  if (!m) return null;
  const parts = S.splitTopLevel(m[2], ",");
  const first = parts[0] || "";
  let angle = 180;
  let shape = "circle";
  let i = 0;
  if (m[1] === "linear") {
    if (/^-?[\d.]+deg$/.test(first)) [angle, i] = [parseFloat(first), 1];
    else if (/^-?[\d.]+turn$/.test(first)) [angle, i] = [parseFloat(first) * 360, 1];
    else if (/^to\s/.test(first)) [angle, i] = [TO_ANGLES[first.replace(/\s+/g, " ")] ?? 180, 1];
  } else if (!parseStop(first)) {
    [shape, i] = [first, 1];
  }
  const stops = parts.slice(i).map(parseStop);
  if (stops.length < 2 || stops.some((s) => !s)) return null;
  if (stops[0].pos == null) stops[0].pos = 0;
  if (stops.at(-1).pos == null) stops.at(-1).pos = 100;
  for (let k = 1; k < stops.length - 1; k++) {
    if (stops[k].pos != null) continue;
    let j = k;
    while (stops[j].pos == null) j++;
    const a = stops[k - 1].pos;
    const b = stops[j].pos;
    for (let q = k; q < j; q++) stops[q].pos = a + ((b - a) * (q - k + 1)) / (j - k + 1);
  }
  return { type: m[1], angle, shape, stops };
};

S.gradientCss = (p) => {
  const stops = [...p.stops]
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `${S.color.css(s.color)} ${S.round(s.pos, 1)}%`)
    .join(", ");
  return p.type === "radial" ? `radial-gradient(${p.shape || "circle"}, ${stops})` : `linear-gradient(${S.round(p.angle, 1)}deg, ${stops})`;
};

S.paintCss = (p) => {
  if (p.type === "solid") return S.color.css(p.color);
  if (p.type === "linear" || p.type === "radial") return S.gradientCss(p);
  if (p.type === "custom") return p.raw;
  return "transparent";
};

const isTextClip = (el) => el.style.backgroundClip === "text" || el.style.getPropertyValue("-webkit-background-clip") === "text";

S.readPaint = (el, target) => {
  if (target === "vector" || (target === "text" && !isTextClip(el))) {
    const c = S.color.toHex8(el.style.color || getComputedStyle(el).color) || "#000000ff";
    return target === "text" && S.color.split(c).alpha === 0 ? { type: "none" } : { type: "solid", color: c };
  }
  const img = el.style.backgroundImage;
  if (img && img !== "none" && img !== "initial") return S.parseGradient(img) || { type: "custom", raw: img };
  const c = S.color.toHex8(el.style.backgroundColor);
  if (c && S.color.split(c).alpha > 0) return { type: "solid", color: c };
  return { type: "none" };
};

S.writePaint = (el, target, p) => {
  const st = el.style;
  if (target === "vector") {
    st.color = S.color.css(p.color);
    return;
  }
  if (p.type === "custom") return; // edited through the code panel
  if (target === "text") {
    for (const prop of ["background", "background-clip", "-webkit-background-clip", "-webkit-text-fill-color"]) st.removeProperty(prop);
    if (p.type === "solid") st.color = S.color.css(p.color);
    else if (p.type === "none") st.color = "transparent";
    else {
      st.backgroundImage = S.gradientCss(p);
      st.setProperty("-webkit-background-clip", "text");
      st.backgroundClip = "text";
      st.color = "transparent";
    }
    return;
  }
  st.removeProperty("background"); // clears every background longhand
  if (p.type === "solid") st.backgroundColor = S.color.css(p.color);
  else if (p.type === "linear" || p.type === "radial") st.backgroundImage = S.gradientCss(p);
};

// ---------- Stroke ----------
S.readStroke = (el, kind) => {
  const st = el.style;
  if (kind === "text") {
    const w = parseFloat(st.getPropertyValue("-webkit-text-stroke-width")) || 0;
    const c = S.color.toHex8(st.getPropertyValue("-webkit-text-stroke-color")) || "#000000ff";
    return { enabled: w > 0, width: w || 1, color: c, style: "solid" };
  }
  if (kind === "vector") {
    const c = S.color.toHex8(st.stroke);
    const w = parseFloat(st.strokeWidth) || 0;
    return { enabled: !!c && w > 0, width: w || 1, color: c || "#000000ff", style: "solid" };
  }
  const w = parseFloat(st.borderTopWidth) || 0;
  const style = st.borderTopStyle || "solid";
  const c = S.color.toHex8(st.borderTopColor) || "#000000ff";
  return { enabled: w > 0 && style !== "none" && style !== "hidden", width: w || 1, style: style === "none" ? "solid" : style, color: c };
};

S.writeStroke = (el, kind, s) => {
  const st = el.style;
  const color = S.color.css(s.color);
  const w = S.round(Math.max(0, s.width));
  if (kind === "text") {
    st.removeProperty("-webkit-text-stroke");
    if (s.enabled) st.setProperty("-webkit-text-stroke", `${w}px ${color}`);
    return;
  }
  if (kind === "vector") {
    for (const p of ["stroke", "stroke-width", "stroke-linejoin"]) st.removeProperty(p);
    if (s.enabled) {
      st.stroke = color;
      st.strokeWidth = `${w}px`;
      st.strokeLinejoin = "round";
    }
    return;
  }
  st.removeProperty("border");
  if (s.enabled) st.border = `${w}px ${s.style} ${color}`;
};

// ---------- Corner radius ----------
const CORNERS = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"];

// Returns 4 px values, or null when a corner uses a non-px value (e.g. 50%) that only the code panel can edit.
S.readRadius = (el) => {
  const vals = CORNERS.map((k) => el.style[k] || "0px");
  if (vals.some((v) => !/^-?[\d.]+px$|^0$/.test(v.split(" ")[0]))) return null;
  return vals.map((v) => parseFloat(v) || 0);
};

S.writeRadius = (el, radii) => {
  el.style.removeProperty("border-radius");
  if (radii.every((r) => r === radii[0])) {
    if (radii[0] > 0) el.style.borderRadius = S.px(radii[0]);
  } else {
    el.style.borderRadius = radii.map(S.px).join(" ");
  }
};

// ---------- Filters ----------
S.FILTER_DEFS = {
  blur: { label: "Blur", unit: "px", def: 0, min: 0, max: 100 },
  brightness: { label: "Brightness", unit: "%", def: 100, min: 0, max: 300 },
  contrast: { label: "Contrast", unit: "%", def: 100, min: 0, max: 300 },
  saturate: { label: "Saturation", unit: "%", def: 100, min: 0, max: 300 },
  grayscale: { label: "Grayscale", unit: "%", def: 0, min: 0, max: 100 },
  sepia: { label: "Sepia", unit: "%", def: 0, min: 0, max: 100 },
  invert: { label: "Invert", unit: "%", def: 0, min: 0, max: 100 },
  "hue-rotate": { label: "Hue", unit: "deg", def: 0, min: -180, max: 180 },
};

const cssFilterProp = (which) => (which === "backdrop" ? "backdrop-filter" : "filter");

S.readFilters = (el, which = "filter") => {
  const out = { values: {}, drops: [], other: [] };
  for (const [k, d] of Object.entries(S.FILTER_DEFS)) out.values[k] = d.def;
  const str = el.style.getPropertyValue(cssFilterProp(which)) || "";
  const re = /([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g;
  let m;
  while ((m = re.exec(str))) {
    const [whole, fn, arg] = m;
    const d = S.FILTER_DEFS[fn];
    if (fn === "drop-shadow") out.drops.push(arg.trim());
    else if (d) {
      let v = parseFloat(arg);
      if (d.unit === "%" && !arg.includes("%")) v *= 100;
      if (d.unit === "deg" && arg.includes("turn")) v *= 360;
      out.values[fn] = Number.isFinite(v) ? v : d.def;
    } else out.other.push(whole);
  }
  return out;
};

S.writeFilters = (el, f, which = "filter") => {
  const parts = [...f.drops.map((d) => `drop-shadow(${d})`), ...f.other];
  for (const [k, d] of Object.entries(S.FILTER_DEFS)) {
    const v = f.values[k];
    if (v != null && Math.abs(v - d.def) > 1e-6) parts.push(`${k}(${S.round(v)}${d.unit})`);
  }
  const prop = cssFilterProp(which);
  el.style.removeProperty(prop);
  if (parts.length) el.style.setProperty(prop, parts.join(" "));
};

// ---------- Shadows ----------
const parseLen = (t) => (/^-?[\d.]+(px)?$/.test(t) ? parseFloat(t) : null);

S.parseShadow = (s) => {
  let inset = false;
  let color = "#00000040";
  const lens = [];
  for (const t of S.splitTopLevel(s, " ")) {
    if (t === "inset") inset = true;
    else if (parseLen(t) != null) lens.push(parseLen(t));
    else color = S.color.toHex8(t) || color;
  }
  if (lens.length < 2) return null;
  return { x: lens[0], y: lens[1], blur: lens[2] ?? 0, spread: lens[3] ?? 0, color, inset };
};

S.readShadows = (el, kind) => {
  let list;
  if (kind === "text") list = S.splitTopLevel(el.style.textShadow, ",");
  else if (kind === "drop") list = S.readFilters(el).drops;
  else list = S.splitTopLevel(el.style.boxShadow, ",");
  return list
    .filter((s) => s && s !== "none")
    .map(S.parseShadow)
    .filter(Boolean);
};

const shadowCss = (s, kind) =>
  kind === "box"
    ? `${s.inset ? "inset " : ""}${S.round(s.x)}px ${S.round(s.y)}px ${S.round(s.blur)}px ${S.round(s.spread)}px ${S.color.css(s.color)}`
    : `${S.round(s.x)}px ${S.round(s.y)}px ${S.round(s.blur)}px ${S.color.css(s.color)}`;

S.writeShadows = (el, kind, list) => {
  if (kind === "drop") {
    const f = S.readFilters(el);
    f.drops = list.map((s) => shadowCss(s, "drop"));
    S.writeFilters(el, f);
    return;
  }
  const prop = kind === "text" ? "text-shadow" : "box-shadow";
  el.style.removeProperty(prop);
  if (list.length) el.style.setProperty(prop, list.map((s) => shadowCss(s, kind)).join(", "));
};
