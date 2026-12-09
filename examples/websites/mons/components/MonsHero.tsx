"use client";

import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Loader from "@/components/Loader";
import { buildContourDataUrl } from "@/lib/contour";
import { KIT, hitKit, type KitPiece } from "@/lib/hero/kit";
import { computeLayout, tierFor, unitFor, type HeroLayout } from "@/lib/hero/layout";
import { createTrail, TRAIL_H, TRAIL_W, type Trail } from "@/lib/hero/trail";
import { createUnmaskRenderer, type UnmaskRenderer } from "@/lib/hero/unmask-gl";

const SRC_A = "/images/mons-masked.webp";
const SRC_B = "/images/mons-unmasked.webp";
const ALT = "Model in a hooded rain shell, smoked visor and face mask, with a black sling bag";

interface MonsHeroProps {
  /** Frame layers behind the model (chevrons, wordmark). */
  backdrop: ReactNode;
  /** Frame layers in front of the model (deco lines, kit tags). */
  overlay: ReactNode;
  /** Viewport-pinned HUD (header, copy card, hint). */
  hud: ReactNode;
}

interface SpecState {
  piece: KitPiece;
  x: number;
  y: number;
  open: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      img.decode().then(
        () => resolve(img),
        () => resolve(img),
      );
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function fontsReady(root: HTMLElement): Promise<void> {
  if (!document.fonts) return;
  const probes: ReadonlyArray<readonly [string, string]> = [
    ["#wm", "900 100px"],
    [".ld-w", "400 40px"],
    [".card-title", "600 20px"],
    [".hint", "500 11px"],
  ];
  await Promise.all(
    probes.map(([sel, spec]) => {
      const el = root.querySelector(sel);
      if (!el) return Promise.resolve();
      return document.fonts.load(`${spec} ${getComputedStyle(el).fontFamily}`).then(
        () => undefined,
        () => undefined,
      );
    }),
  );
  await document.fonts.ready;
}

export default function MonsHero({ backdrop, overlay, hud }: MonsHeroProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const texRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const specRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const ldRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<HeroLayout>(computeLayout(1440, 900));
  const triggerRef = useRef<HTMLElement | null>(null);

  const [loader, setLoader] = useState(true);
  const [tip, setTip] = useState({ name: "", on: false });
  const [spec, setSpec] = useState<SpecState | null>(null);

  const openSpec = useCallback((piece: KitPiece, x: number, y: number) => {
    setSpec({ piece, x, y, open: true });
  }, []);

  const closeSpec = useCallback((restoreFocus = false) => {
    setSpec((s) => (s && s.open ? { ...s, open: false } : s));
    if (restoreFocus && triggerRef.current) triggerRef.current.focus({ preventScroll: true });
    triggerRef.current = null;
  }, []);

  /* Keyboard access: open a piece's specs next to where it sits on screen. */
  const openFromKey = (piece: KitPiece, el: HTMLElement) => {
    const L = layoutRef.current;
    triggerRef.current = el;
    openSpec(piece, L.fx + piece.center[0] * L.s, L.fy + piece.center[1] * L.s);
  };

  /* ───────── Engine: scaling, intro, WebGL trail, parallax, hover ───────── */
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const model = modelRef.current;
    const canvas = canvasRef.current;
    const tipEl = tipRef.current;
    if (!stage || !model || !canvas || !tipEl) return;

    const html = document.documentElement;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => {
      timers.push(window.setTimeout(fn, ms));
    };
    let alive = true;
    let L = layoutRef.current;
    let renderer: UnmaskRenderer | null = null;
    let trail: Trail | null = null;

    const setVar = (name: string, v: number) => stage.style.setProperty(name, String(Math.round(v * 1000) / 1000));

    /* — Scaling — */
    const sizeCanvas = () => {
      if (!renderer) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(Math.min(2048, 1440 * L.s * dpr));
      renderer.setSize(w, Math.round((w * 956) / 1440));
      renderer.draw(performance.now() / 1000);
    };

    const relayout = () => {
      const vw = stage.clientWidth || window.innerWidth;
      const vh = stage.clientHeight || window.innerHeight;
      const tier = tierFor(vw, vh);
      stage.dataset.tier = tier;
      setVar("--k", unitFor(tier, vw, vh));
      let cardH = 0;
      let hintH = 0;
      if (tier === "P") {
        cardH = stage.querySelector<HTMLElement>(".card")?.offsetHeight ?? 0;
        hintH = stage.querySelector<HTMLElement>(".hint")?.offsetHeight ?? 0;
      }
      L = computeLayout(vw, vh, cardH, hintH);
      layoutRef.current = L;
      setVar("--s", L.s);
      setVar("--fx", L.fx);
      setVar("--fy", L.fy);
      setVar("--wmf", L.wmf);
      setVar("--wml", L.wml);
      setVar("--wmt", L.wmt);
      setVar("--clx", L.clx);
      setVar("--crx", L.crx);
      setVar("--tagx", L.tagx);
      setVar("--colw", L.colw);
      setVar("--hint-top", L.hintTop);
      stage.toggleAttribute("data-notags", L.notags);
      sizeCanvas();
    };

    relayout();
    let resizeRaf = 0;
    const onResize = () => {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(relayout);
    };
    window.addEventListener("resize", onResize);

    /* — Contour texture, generated once on mount — */
    later(0, () => {
      if (texRef.current) texRef.current.style.backgroundImage = `url("${buildContourDataUrl()}")`;
    });

    /* — Animation loop: parallax + trail decay. Runs only while something moves. — */
    const target = { x: 0, y: 0 };
    const cur = { x: 0, y: 0 };
    let raf = 0;
    let last = 0;
    let energy = 0;
    let pressed = false;
    let hoverId: string | null = null;

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(64, Math.max(0, now - last));
      last = now;
      let more = false;

      if (cur.x !== target.x || cur.y !== target.y) {
        const a = 1 - Math.exp(-dt / 220);
        cur.x += (target.x - cur.x) * a;
        cur.y += (target.y - cur.y) * a;
        if (Math.abs(target.x - cur.x) < 5e-4 && Math.abs(target.y - cur.y) < 5e-4) {
          cur.x = target.x;
          cur.y = target.y;
        } else more = true;
        stage.style.setProperty("--cx", cur.x.toFixed(4));
        stage.style.setProperty("--cy", cur.y.toFixed(4));
      }

      if (energy > 0 && renderer && trail) {
        trail.decay(dt);
        energy *= Math.pow(0.05, dt / 900);
        if (energy > 0.004) more = true;
        else {
          energy = 0;
          trail.clear();
        }
        renderer.uploadTrail();
        renderer.draw(now / 1000);
      }

      if (more) raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    /* — Pointer — */
    const toFrame = (cx: number, cy: number): [number, number] => [(cx - L.fx) / L.s, (cy - L.fy) / L.s];
    const blocked = (t: EventTarget | null) =>
      t instanceof Element && !!t.closest("[data-hud], .kit-keys, a, button");

    const pieceAt = (e: MouseEvent): KitPiece | null => {
      if (blocked(e.target)) return null;
      const [x, y] = toFrame(e.clientX, e.clientY);
      return hitKit(x, y);
    };

    let tipX = 0;
    let tipY = 0;
    const placeTip = () => {
      const vw = stage.clientWidth;
      const vh = stage.clientHeight;
      const w = tipEl.offsetWidth;
      const h = tipEl.offsetHeight;
      let left = tipX + 18;
      let top = tipY + 16;
      if (left + w > vw - 8) left = tipX - 18 - w;
      if (top + h > vh - 8) top = tipY - 16 - h;
      tipEl.style.transform = `translate3d(${Math.max(8, left)}px, ${Math.max(8, top)}px, 0)`;
    };

    const setHover = (p: KitPiece | null) => {
      const id = p?.id ?? null;
      if (id === hoverId) return;
      hoverId = id;
      stage.style.cursor = p ? "pointer" : "";
      setTip((prev) => (p ? { name: p.name, on: true } : { ...prev, on: false }));
      if (p) requestAnimationFrame(placeTip);
    };

    const onMove = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("#ld")) return;
      const mouse = e.pointerType === "mouse";
      if (!mouse && !pressed) return;
      if (!reduce) {
        const vw = stage.clientWidth;
        const vh = stage.clientHeight;
        target.x = clamp((e.clientX / vw) * 2 - 1, -1, 1);
        target.y = clamp((e.clientY / vh) * 2 - 1, -1, 1);
        if (renderer && trail) {
          const [x, y] = toFrame(e.clientX, e.clientY);
          trail.to((x / 1440) * TRAIL_W, ((y + 28) / 956) * TRAIL_H);
          energy = 1;
        }
        kick();
      }
      if (mouse) {
        const p = pieceAt(e);
        setHover(p);
        if (p) {
          tipX = e.clientX;
          tipY = e.clientY;
          placeTip();
        }
      }
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      pressed = true;
      trail?.lift();
      onMove(e);
    };

    const release = () => {
      trail?.lift();
      target.x = 0;
      target.y = 0;
      kick();
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      pressed = false;
      release();
    };

    const onLeave = () => {
      pressed = false;
      release();
      setHover(null);
    };

    const onClick = (e: MouseEvent) => {
      if (blocked(e.target)) return;
      if (e.target instanceof Element && e.target.closest("#ld")) return;
      const p = pieceAt(e);
      if (p) {
        triggerRef.current = null;
        openSpec(p, e.clientX, e.clientY);
      } else closeSpec();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSpec(true);
    };

    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerdown", onDown);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("click", onClick);
    window.addEventListener("keydown", onKey);

    /* — WebGL — */
    const onLost = (e: Event) => {
      e.preventDefault();
      renderer = null;
      model.classList.remove("gl", "gl-on");
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const initGL = (a: HTMLImageElement, b: HTMLImageElement) => {
      // `?nogl` forces the no-WebGL fallback (handy for testing it)
      if (reduce || new URLSearchParams(window.location.search).has("nogl")) return;
      trail = createTrail();
      if (!trail) return;
      renderer = createUnmaskRenderer(canvas, a, b, trail.canvas);
      if (!renderer) {
        trail = null;
        return;
      }
      sizeCanvas();
      model.classList.add("gl");
      later(350, () => model.classList.add("gl-on"));
    };

    /* — Opening sequence — */
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      html.classList.add("wm-done", "done");
      setLoader(false);
    };

    const fonts = fontsReady(stage);
    fonts.then(() => alive && relayout());

    if (reduce) {
      finish();
      // no trail under reduced motion, so the WebGL layer is never built
    } else {
      later(5000, finish);
      const wait = new Promise<void>((r) => window.setTimeout(r, 420));
      Promise.all([loadImage(SRC_A), loadImage(SRC_B), fonts, wait]).then(([a, b]) => {
        if (!alive) return;
        relayout();
        if (a && b) initGL(a, b);
        if (finished) return;
        const ld = ldRef.current;
        if (!ld) return finish();
        ld.classList.add("ld-full");
        later(90, () => {
          if (finished) return;
          ld.querySelectorAll<HTMLElement>(".ld-s").forEach((s) => {
            s.style.transitionDelay = `${Math.round(Math.random() * 170)}ms`;
          });
          ld.classList.add("ld-out");
          html.classList.add("go");
          later(520, () => html.classList.add("wm-done"));
          later(700, finish);
        });
      });
    }

    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(resizeRaf);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerdown", onDown);
      stage.removeEventListener("pointerup", onUp);
      stage.removeEventListener("pointercancel", onUp);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("click", onClick);
      canvas.removeEventListener("webglcontextlost", onLost);
      renderer?.dispose();
      model.classList.remove("gl", "gl-on");
    };
  }, [openSpec, closeSpec]);

  /* ───────── Spec card placement ───────── */
  useLayoutEffect(() => {
    const el = specRef.current;
    if (!el || !spec?.open) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left: number;
    let top: number;
    if (vw < 640) {
      left = (vw - w) / 2;
      top = vh - h - 16;
    } else {
      left = spec.x + 20;
      if (left + w > vw - 8) left = spec.x - 20 - w;
      left = clamp(left, 8, vw - w - 8);
      top = clamp(spec.y - h / 2, 8, vh - h - 8);
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }, [spec]);

  useEffect(() => {
    if (spec?.open) closeRef.current?.focus({ preventScroll: true });
  }, [spec]);

  return (
    <div id="stage" ref={stageRef} role="region" aria-label="MONS rain shell hero">
      <div className="tex" ref={texRef} aria-hidden="true" />

      <div id="frame">
        {backdrop}
        <div id="model" ref={modelRef}>
          <Image
            src={SRC_A}
            width={2048}
            height={1360}
            alt={ALT}
            priority
            draggable={false}
            sizes="(orientation: portrait) 280vw, 100vw"
          />
          <canvas ref={canvasRef} aria-hidden="true" />
        </div>
        {overlay}
      </div>

      {hud}

      <div className="kit-keys" role="group" aria-label="Kit pieces">
        {KIT.map((p) => (
          <button key={p.id} type="button" onClick={(e) => openFromKey(p, e.currentTarget)}>
            View specs: {p.name}
          </button>
        ))}
      </div>

      <div ref={tipRef} className={tip.on ? "tip on" : "tip"} aria-hidden="true">
        <span className="tip-name">{tip.name}</span>
        <span className="tip-cta">
          Click to view <b>[Specs]</b>
        </span>
      </div>

      <div
        ref={specRef}
        className={spec?.open ? "spec open" : "spec"}
        data-hud
        role="dialog"
        aria-labelledby="spec-title"
      >
        <div className="spec-head">
          <span className="spec-sq" aria-hidden="true" />
          <h2 id="spec-title" className="spec-title">
            {spec?.piece.name}
          </h2>
          <button ref={closeRef} type="button" className="spec-x" aria-label="Close specs" onClick={() => closeSpec(true)}>
            ×
          </button>
        </div>
        <ul>
          {spec?.piece.specs.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

      {loader && <Loader ref={ldRef} />}
    </div>
  );
}
