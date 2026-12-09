/** Offscreen "unmask" trail buffer: soft white blobs on black, decaying over ~0.85 s. */

export const TRAIL_W = 360;
export const TRAIL_H = 239;

export interface Trail {
  canvas: HTMLCanvasElement;
  /** Stamp blobs along the segment from the previous point to (x, y), in trail px. */
  to: (x: number, y: number) => void;
  /** Forget the previous point (next stamp starts a new trail). */
  lift: () => void;
  decay: (dt: number) => void;
  clear: () => void;
}

export function createTrail(): Trail | null {
  const canvas = document.createElement("canvas");
  canvas.width = TRAIL_W;
  canvas.height = TRAIL_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let last: { x: number; y: number } | null = null;

  const clear = () => {
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, TRAIL_W, TRAIL_H);
  };

  const blob = (x: number, y: number, r: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(0.6, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  clear();

  return {
    canvas,
    to(x, y) {
      ctx.globalCompositeOperation = "lighter";
      const prev = last;
      const d = prev ? Math.hypot(x - prev.x, y - prev.y) : 0;
      if (!prev || d > 70) {
        blob(x, y, 24);
      } else if (d > 0) {
        const r = 24 + 10 * Math.min(1, d / 18);
        const step = r * 0.25;
        const n = Math.max(1, Math.ceil(d / step));
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          blob(prev.x + (x - prev.x) * t, prev.y + (y - prev.y) * t, r);
        }
      }
      ctx.globalCompositeOperation = "source-over";
      last = { x, y };
    },
    lift() {
      last = null;
    },
    decay(dt) {
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = `rgba(0,0,0,${1 - Math.pow(0.05, dt / 850)})`;
      ctx.fillRect(0, 0, TRAIL_W, TRAIL_H);
    },
    clear,
  };
}
