/** Kit pieces of the MONS hero, hit-tested in 1440×900 frame coordinates. */

export interface KitPiece {
  id: string;
  name: string;
  specs: readonly [string, string, string];
  /** Rough centre in frame px (used for keyboard activation). */
  center: readonly [number, number];
  hit: (x: number, y: number) => boolean;
}

const inRect = (x: number, y: number, x0: number, x1: number, y0: number, y1: number) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1;

const inEllipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

/** Order matters: first match wins. */
export const KIT: readonly KitPiece[] = [
  {
    id: "visor",
    name: "Rain Visor",
    specs: ["Smoked anti-fog lens", "Wraps under the hood", "Beads and sheds rain"],
    center: [705, 250],
    hit: (x, y) => inRect(x, y, 592, 818, 200, 300),
  },
  {
    id: "mask",
    name: "Filter Mask",
    specs: ["Washable mesh shell", "Swap-in filter insert", "Magnetic quick release"],
    center: [708, 360],
    hit: (x, y) => inRect(x, y, 624, 792, 300, 420),
  },
  {
    id: "hood",
    name: "Storm Hood",
    specs: ["Three-point adjust", "Wired brim holds shape", "Glove-friendly cord locks"],
    center: [705, 130],
    hit: (x, y) => inEllipse(x, y, 705, 235, 150, 180),
  },
  {
    id: "sling",
    name: "Dry Sling",
    specs: ["Welded roll-top body", "Four litre volume", "One-hand buckle release"],
    center: [750, 700],
    hit: (x, y) => inRect(x, y, 585, 915, 590, 900) || inRect(x, y, 505, 640, 470, 640),
  },
  {
    id: "shell",
    name: "Taped Shell",
    specs: ["Three-layer membrane", "Fully taped seams", "Pit zips for airflow"],
    center: [960, 560],
    hit: (x, y) => y > 420 && x >= 270 && x <= 1125 && inEllipse(x, y, 697, 930, 440, 520),
  },
];

export function hitKit(x: number, y: number): KitPiece | null {
  return KIT.find((p) => p.hit(x, y)) ?? null;
}
