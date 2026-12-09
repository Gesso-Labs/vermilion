import type { CSSProperties, Ref } from "react";

const WORD = "MONS";

/** Black pixel-font loader: 10 strips that slice away sideways when the scene is ready. */
export default function Loader({ ref }: { ref?: Ref<HTMLDivElement> }) {
  return (
    <div id="ld" ref={ref} data-hud aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`ld-s ${i % 2 ? "r" : "l"}`} style={{ top: `${i * 10}%` }} />
      ))}
      <div className="ld-w">
        {WORD.split("").map((c, i) => (
          <span key={i} className={i === 0 ? "ld-c ld-c0" : "ld-c"} style={{ "--i": i } as CSSProperties}>
            {c}
            {i === 0 && <span className="ld-ghost">{c}</span>}
          </span>
        ))}
      </div>
      <span className="ld-bar" />
    </div>
  );
}
