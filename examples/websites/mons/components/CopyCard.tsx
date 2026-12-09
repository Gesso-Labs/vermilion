import type { CSSProperties } from "react";

export default function CopyCard() {
  return (
    <section className="card rv rv-lg" data-hud aria-labelledby="hero-title" style={{ "--i": 8 } as CSSProperties}>
      <p className="card-eyebrow">Monsoon Commuter</p>
      <h1 id="hero-title" className="card-title">
        Built for the downpour.
        <br />
        Worn every day.
      </h1>
      <svg className="card-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
        <circle cx="12" cy="12" r="5.5" strokeWidth="1.2" />
        <path d="M12 1v6M12 17v6M1 12h6M17 12h6" strokeWidth="1.2" />
      </svg>
    </section>
  );
}
