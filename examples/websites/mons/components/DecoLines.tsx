import type { CSSProperties } from "react";

const CROSSHAIRS: ReadonlyArray<readonly [number, number]> = [
  [265, 83],
  [980, 433],
  [1188, 578],
];

export default function DecoLines() {
  return (
    <svg id="deco" className="rv" viewBox="0 0 1440 900" aria-hidden="true" style={{ "--i": 2 } as CSSProperties}>
      <g className="leaders" strokeOpacity={0.75}>
        <path d="M403 411 H447 L527 448" />
        <path d="M430 465 H462 L498 486" />
      </g>
      <line x1={282} y1={626} x2={462} y2={497} strokeOpacity={0.55} />
      {CROSSHAIRS.map(([x, y]) => (
        <g key={`${x}-${y}`} strokeWidth={1.2} strokeOpacity={0.8}>
          <circle cx={x} cy={y} r={7} />
          <path d={`M${x - 13} ${y}H${x + 13}M${x} ${y - 13}V${y + 13}`} />
        </g>
      ))}
    </svg>
  );
}
