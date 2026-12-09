/** Scaling system for the 1440×900 design frame (see brief §4). */

export type Tier = "L" | "S" | "P";

export interface HeroLayout {
  tier: Tier;
  /** Frame scale, offset (viewport px) and HUD unit. */
  s: number;
  fx: number;
  fy: number;
  k: number;
  /** Wordmark font size / left / top in frame px. */
  wmf: number;
  wml: number;
  wmt: number;
  /** Chevron shifts, tag shift (frame px), left column width (viewport px). */
  clx: number;
  crx: number;
  tagx: number;
  colw: number;
  hintTop: number;
  notags: boolean;
}

/*
 * Vertical calibration for the wordmark. The brief places the 326px wordmark at
 * top 96 so its ink spans y 131–363; the Archivo build next/font serves sits its
 * caps ~8px lower, so the box is lifted by 0.0245em to land the ink on target.
 */
const WM_LIFT = 0.0245;
export const WM_TOP_L = 96 - WM_LIFT * 326;

export function tierFor(vw: number, vh: number): Tier {
  if (vw / vh < 1.05) return "P";
  return vh >= 560 ? "L" : "S";
}

export function unitFor(tier: Tier, vw: number, vh: number): number {
  if (tier === "L") return Math.min(vw / 1440, vh / 900);
  if (tier === "S") return vh / 900;
  return Math.min(1, vw / 900);
}

/** cardH / hintH are only needed (and measured) for the portrait tier. */
export function computeLayout(vw: number, vh: number, cardH = 0, hintH = 0): HeroLayout {
  const tier = tierFor(vw, vh);
  const k = unitFor(tier, vw, vh);
  const out: HeroLayout = {
    tier,
    s: 1,
    fx: 0,
    fy: 0,
    k,
    wmf: 326,
    wml: 70,
    wmt: WM_TOP_L,
    clx: 0,
    crx: 0,
    tagx: 0,
    colw: 330,
    hintTop: 0,
    notags: false,
  };

  let colR = 0;
  if (tier === "L") {
    const s = vw / 1440;
    out.s = s;
    out.fy = vw / vh > 1.6 ? 0 : vh - 900 * s;
    return out;
  }

  if (tier === "S") {
    const s = vh / 900;
    out.s = s;
    out.fx = 0.64 * vw - 700 * s;
    out.fy = 0;
    out.colw = Math.min(330, Math.max(190, out.fx + 300 * s - 32));
    colR = out.colw;
    out.notags = vw < 700;
  } else {
    out.hintTop = 64 + cardH + 10;
    const stackBottom = out.hintTop + hintH + 12;
    const s = Math.min(vw / 420, (vh - stackBottom) / 780, (vw / 900) * 1.9);
    out.s = s;
    out.fx = vw / 2 - 705 * s;
    out.fy = vh - 900 * s;
    out.notags = vw < 640;
  }

  const { s, fx } = out;
  const winL = (colR - fx) / s;
  const winR = (vw - fx) / s;
  const avail = winR - winL - 40 / s;
  const wmf = 326 * Math.min(1, avail / 1280);
  const inkW = (1280 / 326) * wmf;
  out.wmf = wmf;
  out.wml = winL + (winR - winL - inkW) / 2 - 0.0755 * wmf;
  out.wmt = 131 - (0.107 + WM_LIFT) * wmf;
  out.clx = -fx / s;
  out.crx = winR - 1440;
  out.tagx = Math.max(0, (colR - fx) / s + 16 / s - 255);
  return out;
}
