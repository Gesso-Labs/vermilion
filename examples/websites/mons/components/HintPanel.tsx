import type { CSSProperties } from "react";

export default function HintPanel() {
  return (
    <div className="hint rv rv-lg" data-hud style={{ "--i": 9 } as CSSProperties}>
      <p>Hover to unmask / click a piece to view</p>
      <p>Scroll ↓</p>
    </div>
  );
}
