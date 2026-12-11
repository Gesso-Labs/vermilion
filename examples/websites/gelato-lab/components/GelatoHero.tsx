"use client";

import Image from "next/image";
import { Fragment, useEffect, useRef } from "react";
import HeroNav from "./HeroNav";
import styles from "./GelatoHero.module.css";
import {
  BAND,
  COUPE_FILL,
  FLAVOURS,
  PROP_BOXES,
  PROP_KEYS,
  RING_IMG,
  RING_SRC,
  SHEET_H,
  SHEET_SRC,
  SHEET_W,
  type PropKey,
} from "./gelatoData";

const N = FLAVOURS.length;
const STEP = 360 / N;

type PropPlacement = [x: number, y: number, w: number, rot: number];

type Geometry = {
  u: number;
  portrait: boolean;
  R: number;
  big: number;
  small: number;
  cx: number;
  cy: number;
  D: number;
};

/** cubic-bezier(x1, y1, x2, y2) solved numerically (Newton on x, bisection fallback). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 30; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const ease = cubicBezier(0.42, 0, 0.58, 1);

const hexToRgb = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const BG_RGB = FLAVOURS.map((f) => hexToRgb(f.bg));
const INK_RGB = FLAVOURS.map((f) => hexToRgb(f.ink));
const mixRgb = (a: number[], b: number[], t: number) =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)}, ${Math.round(a[1] + (b[1] - a[1]) * t)}, ${Math.round(
    a[2] + (b[2] - a[2]) * t,
  )})`;

function waitForImage(img: HTMLImageElement) {
  if (img.complete && img.naturalWidth > 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    img.addEventListener("load", () => resolve(), { once: true });
    img.addEventListener("error", () => resolve(), { once: true });
  });
}

function preload(src: string) {
  return new Promise<void>((resolve) => {
    // Same-origin asset (saved under /public), so no crossOrigin is needed and the
    // preload shares the cache entry with the CSS background that uses it.
    const img = new window.Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

export default function GelatoHero() {
  const heroRef = useRef<HTMLElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const ringShadowRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const flavourRef = useRef<HTMLParagraphElement>(null);
  const line1Ref = useRef<HTMLSpanElement>(null);
  const line2Ref = useRef<HTMLSpanElement>(null);
  const bowlRefs = useRef<(HTMLImageElement | null)[]>([]);
  const shadowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const propRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const hero = heroRef.current;
    const ring = ringRef.current;
    const ringShadow = ringShadowRef.current;
    const title = titleRef.current;
    const flavourEl = flavourRef.current;
    const line1 = line1Ref.current;
    const line2 = line2Ref.current;
    if (!hero || !ring || !ringShadow || !title || !flavourEl || !line1 || !line2) return;

    const bowls = bowlRefs.current.filter((b): b is HTMLImageElement => !!b);
    const shadows = shadowRefs.current.filter((s): s is HTMLDivElement => !!s);
    const props = propRefs.current.filter((p): p is HTMLDivElement => !!p);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const HOLD = reduced ? 3000 : 1400;
    const TURN = reduced ? 1 : 500;

    const body = document.body;
    const prevOverflow = body.style.overflow;
    body.style.overflow = "hidden";

    let geo: Geometry | null = null;
    let currentP = 0;
    let shownName = 0;
    let raf = 0;
    let cancelled = false;

    const setName = (i: number) => {
      if (shownName === i) return;
      shownName = i;
      line1.textContent = FLAVOURS[i].name[0];
      line2.textContent = FLAVOURS[i].name[1];
    };

    function layout() {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const portrait = W / H < 0.9;
      let u: number;
      let sw: number;
      let sh: number;
      if (portrait) {
        u = Math.min(W / 390, H / 760);
        sw = 390;
        sh = H / u;
      } else {
        u = H < 560 ? Math.min(W / 1440, H / 770) : Math.min(W / 1440, H / 900);
        sw = 1440;
        sh = 900;
      }

      hero!.classList.toggle(styles.portrait, portrait);
      body.classList.toggle("portrait", portrait);
      hero!.style.setProperty("--u", `${u}px`);
      hero!.style.setProperty("--hs", String(sh));

      const R = portrait ? 222 : 430;
      const big = portrait ? 262 : 470;
      const small = portrait ? 158 : 292;
      let bowlY = 418;
      let copyTop = 0;
      let titleTop = 0;
      if (portrait) {
        const stackH = big + 22 + 138 + 20 + 50;
        const top = 82;
        const avail = sh - 70 - top;
        bowlY = top + Math.max(0, (avail - stackH) * 0.45) + big / 2;
        copyTop = bowlY + big / 2 + 22;
        titleTop = copyTop + 158;
      }
      hero!.style.setProperty("--copyTop", String(copyTop));
      hero!.style.setProperty("--titleTop", String(titleTop));

      const cx = sw / 2;
      const cy = bowlY - R;
      const D = (2 * R) / BAND;
      geo = { u, portrait, R, big, small, cx, cy, D };

      // Marble ring: background crop + radial mask that removes the grey.
      const k = D / (2 * RING_IMG.outer);
      const ri = (D / 2) * (RING_IMG.inner / RING_IMG.outer) * u;
      const ro = (D / 2) * u;
      const mask = `radial-gradient(circle closest-side, transparent ${ri - 1}px, #000 ${ri + 0.5}px, #000 ${
        ro - 1.5
      }px, transparent ${ro}px)`;
      for (const el of [ring!, ringShadow!]) {
        el.style.width = `${D * u}px`;
        el.style.height = `${D * u}px`;
      }
      ring!.style.backgroundSize = `${RING_IMG.size * k * u}px`;
      ring!.style.backgroundPosition = `${(D / 2 - RING_IMG.cx * k) * u}px ${(D / 2 - RING_IMG.cy * k) * u}px`;
      ring!.style.maskImage = mask;
      ring!.style.setProperty("-webkit-mask-image", mask);
      ringShadow!.style.background = `radial-gradient(circle closest-side, transparent ${ri - 10 * u}px, rgba(25,12,45,.16) ${
        ri + 6 * u
      }px, rgba(25,12,45,.16) ${ro - 4 * u}px, transparent ${ro + 14 * u}px)`;
      ringShadow!.style.transform = `translate(${(cx - D / 2) * u}px, ${(cy - D / 2 + 10) * u}px)`;

      // Bowls and their contact shadows.
      const size = big / COUPE_FILL;
      const sd = 1.12 * big;
      for (const b of bowls) {
        b.style.width = `${size * u}px`;
        b.style.height = `${size * u}px`;
      }
      for (const s of shadows) {
        s.style.width = `${sd * u}px`;
        s.style.height = `${sd * u}px`;
      }

      // Props (static), cropped from one sheet with background-position.
      let place: Record<PropKey, PropPlacement>;
      if (portrait) {
        const c = bowlY;
        const t = Math.max(titleTop, sh - 170);
        place = {
          cone: [-50, c + 150, 104, -14],
          rasp: [-26, c + 250, 70, 0],
          blue: [312, c + 170, 96, 0],
          spoonL: [-44, t + 62, 150, 0],
          spoonR: [284, t + 62, 150, 0],
        };
      } else {
        place = {
          cone: [-34, 168, 190, -14],
          rasp: [34, 340, 118, 0],
          blue: [1238, 360, 168, 0],
          spoonL: [86, 760, 210, 0],
          spoonR: [1146, 760, 210, 0],
        };
      }
      PROP_KEYS.forEach((key, i) => {
        const el = props[i];
        if (!el) return;
        const [bx, by, bw, bh] = PROP_BOXES[key];
        const [x, y, w, rot] = place[key];
        const s = w / bw;
        el.style.width = `${w * u}px`;
        el.style.height = `${bh * s * u}px`;
        el.style.backgroundSize = `${SHEET_W * s * u}px ${SHEET_H * s * u}px`;
        el.style.backgroundPosition = `${-bx * s * u}px ${-by * s * u}px`;
        el.style.transform = `translate(${x * u}px, ${y * u}px) rotate(${rot}deg)`;
      });

      // Title fitted to an exact design width.
      const target = portrait ? 350 : 1062;
      title!.style.fontSize = "100px";
      const measured = title!.getBoundingClientRect().width;
      if (measured > 0) title!.style.fontSize = `${(100 * target * u) / measured}px`;
    }

    function render(p: number) {
      if (!geo) return;
      const { u, R, big, small, cx, cy, D } = geo;
      const size = big / COUPE_FILL;
      const sd = 1.12 * big;
      const ratio = small / big;

      for (let i = 0; i < N; i++) {
        let diff = (((i - p) % N) + N) % N;
        if (diff >= N / 2) diff -= N;
        const angle = ((90 - diff * STEP) * Math.PI) / 180;
        const x = cx + R * Math.cos(angle);
        const y = cy + R * Math.sin(angle);
        const ad = Math.abs(diff);
        const scale = ad <= 1 ? 1 + (ratio - 1) * ad : ratio - (ad - 1) * 0.08;
        const rot = (p - i) * STEP;
        const z = 4 + Math.round(100 - ad * 20);
        const bowl = bowls[i];
        const shadow = shadows[i];
        if (bowl) {
          bowl.style.transform = `translate(${(x - size / 2) * u}px, ${(y - size / 2) * u}px) scale(${scale}) rotate(${rot}deg)`;
          bowl.style.zIndex = String(z);
        }
        if (shadow) {
          shadow.style.transform = `translate(${(x - sd / 2) * u}px, ${(y + 0.05 * big * scale - sd / 2) * u}px) scale(${scale})`;
          shadow.style.zIndex = String(z - 1);
        }
      }

      ring!.style.transform = `translate(${(cx - D / 2) * u}px, ${(cy - D / 2) * u}px) rotate(${p * STEP}deg)`;

      const base = Math.floor(p);
      const t = p - base;
      const cur = ((base % N) + N) % N;
      const next = (cur + 1) % N;
      const bg = mixRgb(BG_RGB[cur], BG_RGB[next], t);
      const ink = mixRgb(INK_RGB[cur], INK_RGB[next], t);
      body.style.background = bg;
      hero!.style.setProperty("--bg", bg);
      hero!.style.setProperty("--ink", ink);

      if (t < 0.5) {
        setName(cur);
        flavourEl!.style.opacity = String(1 - 2 * t);
        flavourEl!.style.transform = `translateY(${-2 * t * 8 * u}px)`;
      } else {
        setName(next);
        flavourEl!.style.opacity = String(1 - 2 * (1 - t));
        flavourEl!.style.transform = `translateY(${2 * (1 - t) * 8 * u}px)`;
      }
    }

    let step = 0;
    let phaseStart = 0;
    let last = 0;
    function tick(now: number) {
      if (now - last > 250) phaseStart += now - last;
      last = now;
      const e = now - phaseStart;
      let p: number;
      if (e < HOLD) p = step;
      else if (e < HOLD + TURN) p = step + ease((e - HOLD) / TURN);
      else {
        step = (step + 1) % N;
        phaseStart += HOLD + TURN;
        p = step;
      }
      currentP = p;
      render(p);
      raf = requestAnimationFrame(tick);
    }

    const onResize = () => {
      layout();
      render(currentP);
    };

    Promise.all([
      ...bowls.map(waitForImage),
      preload(RING_SRC),
      preload(SHEET_SRC),
      document.fonts.ready.then(() => undefined),
    ]).then(() => {
      if (cancelled) return;
      layout();
      render(0);
      hero.classList.add(styles.ready);
      window.addEventListener("resize", onResize);
      document.fonts.addEventListener("loadingdone", onResize);
      raf = requestAnimationFrame((now) => {
        phaseStart = now;
        last = now;
        tick(now);
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      document.fonts.removeEventListener("loadingdone", onResize);
      body.style.overflow = prevOverflow;
      body.style.background = "";
      body.classList.remove("portrait");
    };
  }, []);

  return (
    <main ref={heroRef} className={styles.hero} id="hero" aria-label="Gelato Lab">
      <div className={styles.waves} />
      <div className={styles.stage} id="stage">
        <div ref={ringShadowRef} className={styles.ringShadow} />
        <div ref={ringRef} className={styles.ring} style={{ backgroundImage: `url(${RING_SRC})` }} />
        <h1 ref={titleRef} className={styles.title}>
          GELATO LAB
        </h1>

        {FLAVOURS.map((f, i) => (
          <Fragment key={f.bowl}>
            <div
              ref={(el) => {
                shadowRefs.current[i] = el;
              }}
              className={styles.coupeShadow}
            />
            <Image
              ref={(el) => {
                bowlRefs.current[i] = el;
              }}
              className={styles.coupe}
              src={f.bowl}
              width={1400}
              height={1400}
              quality={90}
              loading="eager"
              fetchPriority={i < 2 ? "high" : "auto"}
              sizes="(max-aspect-ratio: 9/10) 70vw, 34vw"
              alt=""
              draggable={false}
            />
          </Fragment>
        ))}

        {PROP_KEYS.map((key, i) => (
          <div
            key={key}
            ref={(el) => {
              propRefs.current[i] = el;
            }}
            className={styles.prop}
            style={{ backgroundImage: `url(${SHEET_SRC})` }}
            aria-hidden="true"
          />
        ))}

        <div className={styles.eyebrow}>ARTISAN</div>
        <p ref={flavourRef} className={styles.flavour}>
          <span ref={line1Ref}>{FLAVOURS[0].name[0]}</span>
          <br />
          <span ref={line2Ref}>{FLAVOURS[0].name[1]}</span>
        </p>
        <button className={styles.buy} type="button">
          BUY NOW
        </button>
      </div>
      <div className={styles.vignette} />
      <HeroNav />
    </main>
  );
}
