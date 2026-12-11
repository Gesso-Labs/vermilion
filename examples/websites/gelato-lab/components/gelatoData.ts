export type Flavour = {
  name: [string, string];
  bg: string;
  ink: string;
  bowl: string;
};

/** Loop order. Bowl i on the ring always carries flavour i. */
export const FLAVOURS: Flavour[] = [
  { name: ["BERRY /", "ROSE"], bg: "#9C8FD0", ink: "#34284A", bowl: "/images/bowl-berry-rose.webp" },
  { name: ["PISTACHIO /", "CREAM"], bg: "#E8A0B4", ink: "#4A1F33", bowl: "/images/bowl-pistachio-cream.webp" },
  { name: ["MANGO /", "PASSION"], bg: "#F5D4BA", ink: "#5A3216", bowl: "/images/bowl-mango-passion.webp" },
  { name: ["DARK CHOC /", "HAZELNUT"], bg: "#C49A9A", ink: "#3B2222", bowl: "/images/bowl-darkchoc-hazelnut.webp" },
  { name: ["BLUEBERRY /", "LAVENDER"], bg: "#EBD98A", ink: "#2D2F63", bowl: "/images/bowl-blueberry-lavender.webp" },
];

export const RING_SRC = "/images/marble-ring.webp";
export const SHEET_SRC = "/images/props-sheet.webp";
export const SHEET_W = 1024;
export const SHEET_H = 688;

/** Marble ring geometry in the 1024 image. */
export const RING_IMG = { cx: 507.5, cy: 502.5, outer: 462.5, inner: 354, size: 1024 };
export const BAND = (RING_IMG.outer + RING_IMG.inner) / 2 / RING_IMG.outer;
export const COUPE_FILL = 0.985;

export type PropKey = "cone" | "rasp" | "blue" | "spoonL" | "spoonR";
export const PROP_KEYS: PropKey[] = ["cone", "rasp", "blue", "spoonL", "spoonR"];

/** Crop boxes in sheet pixels: [x, y, w, h]. */
export const PROP_BOXES: Record<PropKey, [number, number, number, number]> = {
  cone: [100, 63, 249, 276],
  rasp: [405, 214, 137, 132],
  blue: [691, 130, 186, 160],
  spoonL: [127, 381, 234, 211],
  spoonR: [658, 380, 233, 218],
};
