import Link from "next/link";
import type { CSSProperties } from "react";

const NAV = ["Shop", "Tech", "Journal"] as const;

export default function SiteHeader() {
  return (
    <header data-hud>
      <Link href="/" className="logo rv" aria-label="MONS home" style={{ "--i": 0 } as CSSProperties}>
        <span className="logo-chip" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </Link>
      <nav className="nav rv rv-fade" aria-label="Primary" style={{ "--i": 1 } as CSSProperties}>
        {NAV.map((label) => (
          <a key={label} href={`#${label.toLowerCase()}`}>
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}
