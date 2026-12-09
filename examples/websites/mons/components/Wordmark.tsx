import type { CSSProperties } from "react";

/** Horizontal offsets (px) the six glitch slices enter from. */
const SLICE_OFFSETS = [-96, 124, -48, 130, -112, 64];

export default function Wordmark() {
  return (
    <div id="wm" role="img" aria-label="MONS">
      <span className="band" aria-hidden="true">
        MONS
      </span>
      {SLICE_OFFSETS.map((ox, j) => (
        <span
          key={j}
          className="slice"
          aria-hidden="true"
          style={
            {
              clipPath: `inset(${((j / 6) * 100).toFixed(3)}% 0 ${(((5 - j) / 6) * 100).toFixed(3)}% 0)`,
              "--ox": `${ox}px`,
            } as CSSProperties
          }
        >
          MONS
        </span>
      ))}
      <span className="glass g1 rv" style={{ "--i": 3 } as CSSProperties} />
      <span className="glass g2 rv" style={{ "--i": 4 } as CSSProperties} />
    </div>
  );
}
