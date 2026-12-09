/**
 * Topographic contour texture for the MONS hero.
 * Marching squares over a 3-octave value-noise field on a 1440×900 canvas,
 * keeping only the segments near the edges (the centre stays clean).
 * Returns a base64 `data:image/svg+xml` URL. Deterministic (seeded).
 */

const W = 1440;
const H = 900;
const CELL = 12;
const OPACITIES = [0.18, 0.36, 0.55, 0.75] as const;

function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 144269504)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function field(x: number, y: number): number {
  return (
    valueNoise(x / 260, y / 260, 11) * 0.65 +
    valueNoise(x / 120 + 17.3, y / 120 - 4.1, 23) * 0.25 +
    valueNoise(x / 55 - 9.7, y / 55 + 31.9, 37) * 0.1
  );
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/* Edge pairs per marching-squares case. Edges: 0 top, 1 right, 2 bottom, 3 left.
   Corner bits: top-left 8, top-right 4, bottom-right 2, bottom-left 1. */
const CASES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [
    [0, 1],
    [3, 2],
  ],
  [[0, 2]],
  [[0, 3]],
  [[0, 3]],
  [[0, 2]],
  [
    [0, 3],
    [1, 2],
  ],
  [[0, 1]],
  [[3, 1]],
  [[2, 1]],
  [[3, 2]],
  [],
];

export function buildContourSvg(): string {
  const cols = W / CELL;
  const rows = H / CELL;
  const stride = cols + 1;
  const v = new Float32Array(stride * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) v[j * stride + i] = field(i * CELL, j * CELL);
  }

  const paths: string[][] = [[], [], [], []];
  const r1 = (n: number) => Math.round(n * 10) / 10;

  for (let level = 0.3; level <= 0.8 + 1e-9; level += 0.03) {
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const tl = v[j * stride + i];
        const tr = v[j * stride + i + 1];
        const br = v[(j + 1) * stride + i + 1];
        const bl = v[(j + 1) * stride + i];
        const idx = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) | (br > level ? 2 : 0) | (bl > level ? 1 : 0);
        const segs = CASES[idx];
        if (!segs.length) continue;
        const x0 = i * CELL;
        const y0 = j * CELL;
        const edgePoint = (e: number): [number, number] => {
          switch (e) {
            case 0:
              return [x0 + ((level - tl) / (tr - tl)) * CELL, y0];
            case 1:
              return [x0 + CELL, y0 + ((level - tr) / (br - tr)) * CELL];
            case 2:
              return [x0 + ((level - bl) / (br - bl)) * CELL, y0 + CELL];
            default:
              return [x0, y0 + ((level - tl) / (bl - tl)) * CELL];
          }
        };
        for (const [ea, eb] of segs) {
          const [ax, ay] = edgePoint(ea);
          const [bx, by] = edgePoint(eb);
          const dx = Math.abs((ax + bx) / 2 - W / 2) / (W / 2);
          const dy = Math.abs((ay + by) / 2 - H / 2) / (H / 2);
          const w = clamp01((Math.max(dx * 1.05, dy * 0.6) - 0.35) / 0.5);
          if (w <= 0.05) continue;
          const g = w < 0.3 ? 0 : w < 0.55 ? 1 : w < 0.8 ? 2 : 3;
          paths[g].push(`M${r1(ax)} ${r1(ay)}L${r1(bx)} ${r1(by)}`);
        }
      }
    }
  }

  const groups = paths
    .map((d, g) =>
      d.length
        ? `<path vector-effect="non-scaling-stroke" stroke-opacity="${OPACITIES[g]}" d="${d.join("")}"/>`
        : "",
    )
    .join("");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">` +
    `<g fill="none" stroke="#9AA0A6" stroke-width="1" stroke-linecap="round">${groups}</g></svg>`
  );
}

export function buildContourDataUrl(): string {
  const svg = buildContourSvg();
  const b64 = typeof btoa === "function" ? btoa(svg) : Buffer.from(svg).toString("base64");
  return `data:image/svg+xml;base64,${b64}`;
}
