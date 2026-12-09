import type { CSSProperties } from "react";

export default function KitTags() {
  return (
    <div id="tags">
      <span className="tag rv" style={{ left: 288, top: 401, "--i": 5 } as CSSProperties}>
        TRK 01 / Hood
      </span>
      <span className="tag rv" style={{ left: 262, top: 455, "--i": 6 } as CSSProperties}>
        TRK 02 / Shell + Sling
      </span>
      <svg
        className="brackets rv"
        viewBox="0 0 1440 900"
        aria-hidden="true"
        style={{ "--i": 7 } as CSSProperties}
      >
        <path d="M281 403V393H291M255 457V447H265M386 419H396V409M413 473H423V463" />
      </svg>
    </div>
  );
}
