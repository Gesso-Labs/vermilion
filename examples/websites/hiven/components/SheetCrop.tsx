export type Sheet = 1 | 2;
export type Quadrant = "tl" | "tr" | "bl" | "br";

const POSITIONS: Record<Quadrant, string> = {
  tl: "1.15% 1.15%",
  tr: "98.85% 1.15%",
  bl: "1.15% 98.85%",
  br: "98.85% 98.85%",
};

/** One round photo cut from a 2×2 contact sheet (500px window inside each 512px quadrant). */
export function SheetCrop({ sheet, quadrant }: { sheet: Sheet; quadrant: Quadrant }) {
  return (
    <i
      aria-hidden="true"
      style={{
        backgroundImage: `url(/images/sheet-${sheet}.webp)`,
        backgroundPosition: POSITIONS[quadrant],
      }}
    />
  );
}
