/**
 * HIVEN stage engine: layout (plate unit s / UI unit c), tween channels, stepped scenes,
 * input (wheel / touch / keys / nav), hero water crossfade loop and cutout clean-up.
 * Plain DOM code, started once from the HivenStage client component.
 */

type Ease = (t: number) => number;
type Key = [x: number, y: number, w: number];

export const JAR_R = 680 / 592;
export const HAND_R = 262 / 858;

const JAR_SRC = "/images/jar-cutout.webp";
const HAND_SRC = "/images/hand-cutout.webp";
const JAR_CROP: [number, number, number, number] = [214, 158, 592, 680];
const HAND_CROP: [number, number, number, number] = [0, 240, 858, 262];

/* ---------- Curves ---------- */

function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const EJ = bezier(0.3, 0, 0.05, 1); // jar moves
const EP = bezier(0.3, 0, 0.15, 1); // panels and fades
const EF = bezier(0.25, 0.1, 0.25, 1); // opacity
const EY = bezier(0.5, 0, 0.1, 1); // delayed drop
const EI = bezier(0.5, 0, 0, 1); // load intro rise

/* ---------- Channels ---------- */

class Channel {
  v: number;
  to: number;
  active = false;
  private from: number;
  private t0 = 0;
  private dur = 0;
  private ease: Ease = (t) => t;

  constructor(v: number) {
    this.v = this.from = this.to = v;
  }

  /** Tween from the live value, so interrupting is seamless. */
  set(to: number, dur: number, delay: number, ease: Ease, now: number) {
    this.from = this.v;
    this.to = to;
    this.dur = dur;
    this.t0 = now + delay;
    this.ease = ease;
    this.active = true;
    if (dur <= 0 && delay <= 0) this.snap(to);
  }

  snap(v = this.to) {
    this.v = this.from = this.to = v;
    this.active = false;
  }

  tick(now: number) {
    if (!this.active || now < this.t0) return;
    const t = this.dur > 0 ? (now - this.t0) / this.dur : 1;
    if (t >= 1) this.snap(this.to);
    else this.v = this.from + (this.to - this.from) * this.ease(t);
  }
}

/* ---------- Cutout clean-up ---------- */

async function cleanCutout(img: HTMLImageElement, url: string, crop: number[], urls: string[]) {
  try {
    const src = new Image();
    src.crossOrigin = "anonymous";
    src.src = url;
    await src.decode();
    const k = src.naturalWidth / 1024;
    const [x, y, w, h] = crop;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d context");
    ctx.drawImage(src, x * k, y * k, w * k, h * k, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    const px = data.data;
    const n = w * h;
    let a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = px[i * 4 + 3];

    // Erode twice: 4-neighbour minimum (out-of-bounds neighbours are ignored).
    for (let pass = 0; pass < 2; pass++) {
      const b = new Float32Array(n);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const p = j * w + i;
          let m = a[p];
          if (i > 0 && a[p - 1] < m) m = a[p - 1];
          if (i < w - 1 && a[p + 1] < m) m = a[p + 1];
          if (j > 0 && a[p - w] < m) m = a[p - w];
          if (j < h - 1 && a[p + w] < m) m = a[p + w];
          b[p] = m;
        }
      }
      a = b;
    }

    // Feather once: (4 × own + neighbours) ÷ samples.
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const p = j * w + i;
        let sum = 4 * a[p];
        let cnt = 4;
        if (i > 0) (sum += a[p - 1]), cnt++;
        if (i < w - 1) (sum += a[p + 1]), cnt++;
        if (j > 0) (sum += a[p - w]), cnt++;
        if (j < h - 1) (sum += a[p + w]), cnt++;
        px[p * 4 + 3] = Math.round(sum / cnt);
      }
    }
    ctx.putImageData(data, 0, 0);

    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.92));
    if (!blob) throw new Error("toBlob failed");
    const blobUrl = URL.createObjectURL(blob);
    urls.push(blobUrl);
    img.src = blobUrl;
    await img.decode();
    img.classList.add("clean");
  } catch {
    // Fallback: the raw cutout (CSS object-view-box frames its crop rectangle).
    img.classList.remove("clean");
    img.src = url;
    try {
      await img.decode();
    } catch {
      /* ignore */
    }
  }
}

/* ---------- Engine ---------- */

type Layout = {
  vw: number;
  vh: number;
  portrait: boolean;
  K: Key[]; // per state: 0 hero, 1 ingredients, 2 benefits, 3 scene
  W: number;
  hw: number;
  hx0: number;
  handTop: number;
};

export type HivenApi = { go: (n: number, instant?: boolean) => void; readonly state: number };

declare global {
  interface Window {
    hiven?: HivenApi;
  }
}

const DESKTOP_CHIPS: [number, number][] = [
  [230, 421], // Wild Acacia
  [454, 268], // Lavender
  [720, 196], // Honeycomb
  [988, 278], // Bee Pollen
  [1212, 439], // Bee Resin
];

const HASH_SCENES: Record<string, number> = { products: 1, about: 2, reviews: 2, contact: 3 };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

export function startHiven(root: HTMLElement): () => void {
  const doc = document.documentElement;
  const q = <T extends Element = HTMLElement>(sel: string) => {
    const el = root.querySelector<T>(sel);
    if (!el) throw new Error(`HIVEN: missing ${sel}`);
    return el;
  };

  const stage = q(".stage");
  const nav = q(".nav");
  const hero = q(".hero");
  const heroFrame = q(".hero .frame");
  const mark = q(".mark");
  const ingr = q(".ingr");
  const chips = Array.from(root.querySelectorAll<HTMLElement>(".chip"));
  const bene = q(".bene");
  const rowsEl = q(".rows");
  const scene = q(".scene");
  const jar = q<HTMLImageElement>(".jar");
  const hand = q<HTMLImageElement>(".hand");
  const vids = Array.from(root.querySelectorAll<HTMLVideoElement>(".hero video"));

  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = mq.matches;
  let disposed = false;
  let started = false;
  let state = 0;
  let timers: number[] = [];
  const blobUrls: string[] = [];

  const jx = new Channel(0);
  const jy = new Channel(0);
  const jw = new Channel(0);
  const heroC = new Channel(1);
  const beneC = new Channel(0);
  const handOut = new Channel(0);
  const rowsC = new Channel(0);
  const sceneC = new Channel(0);
  const intro = new Channel(0);
  const channels = [jx, jy, jw, heroC, beneC, handOut, rowsC, sceneC, intro];

  let L: Layout = { vw: 0, vh: 0, portrait: false, K: [], W: 1, hw: 0, hx0: 0, handTop: 0 };
  let dirty = true;

  const px = (n: number) => `${n}px`;
  const setVar = (name: string, value: string) => doc.style.setProperty(name, value);

  function placeChip(el: HTMLElement, x: number, y: number) {
    el.style.left = px(x);
    el.style.top = px(y);
  }

  /* ----- Layout ----- */
  function layout() {
    const vw = window.innerWidth;
    const vh = stage.clientHeight || window.innerHeight;
    const s = Math.max(vw / 1440, vh / 900);
    const fl = (vw - 1440 * s) / 2;
    const ft = (vh - 900 * s) / 2;
    const c = Math.min(vw / 1440, vh / 900);
    const ul = (vw - 1440 * c) / 2;
    const ut = (vh - 900 * c) / 2;
    const portrait = vw / vh < 0.9;
    const F = (x: number, y: number, w: number): Key => [fl + x * s, ft + y * s, w * s];
    const U = (x: number, y: number, w: number): Key => [ul + x * c, ut + y * c, w * c];

    setVar("--s", px(s));
    setVar("--c", px(c));
    setVar("--fl", px(fl));
    setVar("--ft", px(ft));
    root.classList.toggle("portrait", portrait);

    const navBottom = nav.getBoundingClientRect().bottom;

    // Chips
    const chip = portrait ? clamp(0.17 * vw, 58, 96) : Math.max(44, 116 * c);
    const cn = portrait ? clamp(0.034 * vw, 12, 17) : Math.max(12, 21 * c);
    const cs = portrait ? clamp(0.029 * vw, 11, 15) : Math.max(11, 17.5 * c);
    setVar("--chip", px(chip));
    setVar("--cn", px(cn));
    setVar("--cs", px(cs));

    let K1: Key;
    if (!portrait) {
      const kx = Math.max(c, (0.96 * vw) / 1440);
      const dy = Math.max(0, navBottom + 6 - (ut + 196 * c - chip / 2));
      DESKTOP_CHIPS.forEach(([x, y], i) => chips[i] && placeChip(chips[i], vw / 2 + (x - 720) * kx, ut + y * c + dy));
      K1 = U(720, 1012, 466);
      K1[1] += dy;
    } else {
      const top = Math.max(64, 0.06 * vh) + chip / 2 + 8;
      const row2 = top + chip + Math.max(84, 0.1 * vh);
      const pos: [number, number][] = [
        [0.25, row2], // Wild Acacia
        [0.2, top + 0.35 * chip], // Lavender
        [0.5, top], // Honeycomb
        [0.8, top + 0.35 * chip], // Bee Pollen
        [0.75, row2], // Bee Resin
      ];
      let low = 0;
      pos.forEach(([fx, y], i) => {
        const el = chips[i];
        if (!el) return;
        const cy = y + 0.55 * chip;
        placeChip(el, fx * vw, cy);
        low = Math.max(low, cy - chip / 2 + el.offsetHeight);
      });
      const w1 = Math.min(0.72 * vw, 0.42 * vh);
      K1 = [vw / 2, Math.max(vh + 0.16 * w1 * JAR_R, low + 10 + w1 * JAR_R), w1];
    }

    // Jar keyframes
    const K0 = F(720, 490, 290);
    if (portrait) K0[2] = Math.min(K0[2], 0.48 * vw);
    let K2: Key;
    let hw: number;
    let hx0: number;
    if (!portrait) {
      K2 = U(465, 640, 300);
      hw = K2[2] * 3.05;
      hx0 = K2[0] - 0.56 * hw;
      K2[0] = hx0 + 0.63 * hw;
    } else {
      const w = Math.min(0.4 * vw, 0.22 * vh);
      hw = 3.2 * w;
      hx0 = vw / 2 - 0.63 * hw;
      K2 = [vw / 2, 0.8 * vh, w];
    }
    const handTop = K2[1] + 0.13 * (K2[2] * JAR_R) - 0.3 * (hw * HAND_R);
    const K4 = F(720, 697, 183);
    const K: Key[] = [K0, K1, K2, K4];
    const W = Math.max(K0[2], K1[2], K2[2], K4[2]);

    jar.style.width = px(W);
    jar.style.height = px(W * JAR_R);
    hand.style.width = px(hw);
    hand.style.height = px(hw * HAND_R);

    // Benefits
    if (!portrait) {
      setVar("--rt", px(Math.max(48, 96 * c)));
      setVar("--rh", px(Math.max(14, 25 * c)));
      setVar("--rp", px(Math.max(11, 16.5 * c)));
      setVar("--rg", px(Math.max(14, 40 * c)));
      setVar("--rw", px(Math.max(200, 330 * c)));
      setVar("--rl", px(ul + 915 * c));
    } else {
      setVar("--rt", px(clamp(0.13 * vw, 48, 76)));
      setVar("--rh", px(clamp(0.042 * vw, 15, 22)));
      setVar("--rp", px(clamp(0.033 * vw, 12, 16)));
      setVar("--rg", px(clamp(0.022 * vh, 12, 26)));
      setVar("--rw", "none");
      setVar("--rl", px(Math.max(18, 0.06 * vw)));
      setVar("--rtop", px(Math.max(64, 0.07 * vh) + 10));
    }

    // CTA
    if (!portrait) {
      setVar("--th", px(Math.max(17, 34 * c)));
      setVar("--tf", px(Math.max(12, 16 * c)));
      setVar("--tb", px(Math.max(16, 30 * c)));
      setVar("--ctop", px(ut + 150 * c));
    } else {
      setVar("--th", px(clamp(0.052 * vw, 16, 34)));
      setVar("--tf", "14px");
      setVar("--tb", "20px");
      setVar("--ctop", px(Math.max(84, 0.13 * vh)));
    }

    // Wordmark: measured width → font size; cap centre at the jar's upper quarter.
    const target = portrait ? 0.9 * vw : Math.min(960 * s, 0.9 * vw);
    mark.style.fontSize = "100px";
    const range = document.createRange();
    range.selectNodeContents(mark);
    const w100 = range.getBoundingClientRect().width || 340;
    const fs = (100 * target) / w100;
    mark.style.fontSize = px(fs);
    const jarH = K0[2] * JAR_R;
    const jarTop = K0[1] - jarH;
    let top = jarTop + 0.25 * jarH - 0.354 * fs - 0.2 * fs;
    if (top + 0.2 * fs < navBottom + 12) top = navBottom + 12 - 0.2 * fs;
    mark.style.top = px(top);

    L = { vw, vh, portrait, K, W, hw, hx0, handTop };
    dirty = true;
  }

  /** Snap every channel to the current state (resize). */
  function snapAll() {
    const k = L.K[state];
    jx.snap(k[0]);
    jy.snap(k[1]);
    jw.snap(k[2]);
    for (const ch of [heroC, beneC, handOut, rowsC, sceneC, intro]) ch.snap();
    if (started) intro.snap(0);
    dirty = true;
  }

  /* ----- Scenes ----- */
  function go(target: number, instant = false) {
    const n = clamp(Math.round(target), 0, 3);
    const prev = state;
    if (n === prev && !instant) return;
    state = n;
    if (reduced) instant = true;
    const now = performance.now();
    const T = (ch: Channel, to: number, dur: number, delay = 0, ease: Ease = EP) =>
      instant ? ch.snap(to) : ch.set(to, dur, delay, ease, now);

    const k = L.K[n];
    if (n === 3 && prev === 2) {
      // One continuous path off the palm, onto the pedestal.
      T(jx, k[0], 700, 0, EJ);
      T(jy, k[1], 1600, 0, EY);
      T(jw, k[2], 1600, 0, EJ);
    } else {
      T(jx, k[0], 1150, 0, EJ);
      T(jy, k[1], 1150, 0, EJ);
      T(jw, k[2], 1150, 0, EJ);
    }

    T(heroC, n === 0 ? 1 : 0, 700);
    if (n < 3) T(beneC, n === 2 ? 1 : 0, 650);
    T(sceneC, n === 3 ? 1 : 0, 650, n === 3 ? 350 : 0);
    if (n === 2) T(rowsC, 1, 500, prev === 3 ? 300 : 0, EF);
    else T(rowsC, 0, 400, 0, EF);
    if (n === 3) T(handOut, 1, 600);
    else if (n === 2) T(handOut, 0, 650, prev === 3 ? 150 : 0);
    else T(handOut, 0, 0, handOut.v > 0.001 ? 700 : 0); // return only once the panel is gone

    // Class-driven CSS entrances
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
    const on = (el: HTMLElement, delay: number) => {
      if (instant || delay <= 0) el.classList.add("on");
      else timers.push(window.setTimeout(() => el.classList.add("on"), delay));
    };
    if (n !== 1) ingr.classList.remove("on");
    if (n !== 2) bene.classList.remove("on");
    if (n !== 3) scene.classList.remove("on");
    if (n === 1) on(ingr, prev < 1 ? 1000 : 600);
    if (n === 2) on(bene, prev < 2 ? 550 : 350);
    if (n === 3) on(scene, 1350);
    scene.inert = n !== 3;
    dirty = true;
  }

  /* ----- Render (once per frame) ----- */
  function render() {
    const W = L.W;
    jar.style.transform = `translate3d(${jx.v - W / 2}px, ${jy.v - W * JAR_R + intro.v}px, 0) scale(${jw.v / W})`;
    hero.style.opacity = String(heroC.v);
    hero.style.visibility = heroC.v < 0.001 ? "hidden" : "";
    heroFrame.style.transform = `translate3d(0, ${intro.v}px, 0) scale(${1 + (1 - heroC.v) * 0.06})`;
    bene.style.transform = `translate3d(0, ${(1 - beneC.v) * 100}%, 0)`;
    hand.style.transform = `translate3d(${L.hx0 - handOut.v * (L.hx0 + 1.05 * L.hw)}px, ${
      L.handTop + (1 - beneC.v) * L.vh
    }px, 0)`;
    rowsEl.style.opacity = String(rowsC.v);
    scene.style.transform = `translate3d(0, ${(1 - sceneC.v) * 100}%, 0)`;
    nav.classList.toggle("light", sceneC.v > 0.96);
  }

  /* ----- Hero water loop (two-video crossfade) ----- */
  const [vA, vB] = vids;
  const vid = { active: vA, other: vB, fading: false, fadeAt: 0, paused: false };
  for (const v of vids) {
    v.muted = true;
    v.playsInline = true;
  }
  if (vA) vA.style.zIndex = "1";
  if (vB) vB.style.zIndex = "2";

  function startVideo() {
    if (!vA || reduced) return;
    vA.currentTime = 0;
    vA.addEventListener("playing", () => (vA.style.opacity = "1"), { once: true });
    vA.play().catch(() => {});
  }

  function finishFade() {
    vid.active.pause();
    vid.active.style.opacity = "0";
    const a = vid.active;
    vid.active = vid.other;
    vid.other = a;
    vid.fading = false;
  }

  function videoTick(now: number) {
    if (!vA || !vB || reduced) return;
    const hidden = state !== 0 && heroC.v < 0.01;
    if (hidden) {
      if (!vid.paused) {
        if (vid.fading) finishFade();
        vA.pause();
        vB.pause();
        vid.paused = true;
      }
      return;
    }
    if (vid.paused) {
      vid.paused = false;
      vid.active.play().catch(() => {});
    }
    const a = vid.active;
    if (!vid.fading && a.duration && a.currentTime >= a.duration - 0.6) {
      const b = vid.other;
      b.currentTime = 0;
      b.style.zIndex = "2";
      a.style.zIndex = "1";
      b.play().catch(() => {});
      b.style.opacity = "1";
      vid.fading = true;
      vid.fadeAt = now;
    } else if (vid.fading && now - vid.fadeAt >= 600) {
      finishFade();
    }
  }

  /* ----- Frame loop ----- */
  let raf = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    let moving = false;
    for (const ch of channels) {
      if (ch.active) {
        ch.tick(now);
        moving = true;
      }
    }
    if (moving || dirty) {
      render();
      dirty = false;
    }
    videoTick(now);
  }

  /* ----- Input ----- */
  let lockUntil = 0;
  function step(dir: number) {
    const n = clamp(state + dir, 0, 3);
    if (n === state) return;
    go(n);
    lockUntil = performance.now() + 1000;
  }

  let wLast = 0;
  let wPrev = 0;
  let wAcc = 0;
  let wUsed = false;
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const now = performance.now();
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? L.vh : 1);
    const a = Math.abs(d);
    const fresh = now - wLast > 160 || a > 1.6 * wPrev + 4;
    wLast = now;
    wPrev = a;
    if (fresh) {
      wAcc = 0;
      wUsed = false;
    }
    if (!started || wUsed || now < lockUntil) return;
    wAcc += d;
    if (Math.abs(wAcc) > 24) {
      wUsed = true;
      const dir = Math.sign(wAcc);
      wAcc = 0;
      step(dir);
    }
  };

  let touchY: number | null = null;
  const onTouchStart = (e: TouchEvent) => {
    touchY = e.touches[0]?.clientY ?? null;
  };
  const onTouchMove = (e: TouchEvent) => {
    if (e.cancelable) e.preventDefault();
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (touchY === null) return;
    const end = e.changedTouches[0]?.clientY ?? touchY;
    const d = touchY - end;
    touchY = null;
    if (!started || Math.abs(d) <= 40 || performance.now() < lockUntil) return;
    step(d > 0 ? 1 : -1);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    let dir = 0;
    switch (e.key) {
      case "ArrowDown":
      case "PageDown":
      case " ":
        dir = 1;
        break;
      case "ArrowUp":
      case "PageUp":
        dir = -1;
        break;
      case "Home":
        e.preventDefault();
        if (started) go(0);
        return;
      case "End":
        e.preventDefault();
        if (started) go(3);
        return;
      default:
        return;
    }
    e.preventDefault();
    if (!started || performance.now() < lockUntil) return;
    step(dir);
  };

  const onClick = (e: MouseEvent) => {
    const link = (e.target as Element | null)?.closest<HTMLElement>("[data-go]");
    if (!link) return;
    e.preventDefault();
    go(Number(link.dataset.go));
    lockUntil = performance.now() + 1000;
  };

  const onResize = () => {
    layout();
    snapAll();
  };

  const onMotionChange = () => {
    reduced = mq.matches;
    if (reduced) {
      for (const v of vids) {
        v.pause();
        v.style.opacity = "0";
      }
    } else if (state === 0) {
      startVideo();
    }
  };

  /* ----- Boot ----- */
  layout();
  snapAll();
  go(0, true);
  scene.inert = true;
  startVideo();

  function begin() {
    if (started || disposed) return;
    started = true;
    layout();
    snapAll();
    if (!reduced) {
      intro.snap(0.276 * L.vh);
      intro.set(0, 1600, 0, EI, performance.now());
    }
    // Deep links (#products, #about, #reviews, #contact) open straight on their scene.
    const deep = HASH_SCENES[window.location.hash.slice(1).toLowerCase()];
    if (deep) {
      intro.snap(0);
      go(deep, true);
    }
    dirty = true;
    render();
    doc.classList.remove("intro");
  }

  const failsafe = window.setTimeout(begin, 3500);
  Promise.allSettled([
    document.fonts?.ready,
    cleanCutout(jar, JAR_SRC, JAR_CROP, blobUrls),
    cleanCutout(hand, HAND_SRC, HAND_CROP, blobUrls),
  ]).then(() => {
    window.clearTimeout(failsafe);
    // Fonts may have changed the wordmark metrics.
    begin();
  });

  raf = requestAnimationFrame(frame);
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("touchend", onTouchEnd);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", onResize);
  root.addEventListener("click", onClick);
  mq.addEventListener("change", onMotionChange);

  window.hiven = {
    go,
    get state() {
      return state;
    },
  };

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(failsafe);
    timers.forEach((t) => window.clearTimeout(t));
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("resize", onResize);
    root.removeEventListener("click", onClick);
    mq.removeEventListener("change", onMotionChange);
    for (const v of vids) v.pause();
    if (window.hiven?.go === go) delete window.hiven;
    // Blob URLs stay valid while the images show them; a remount cleans fresh copies.
    void blobUrls;
  };
}
