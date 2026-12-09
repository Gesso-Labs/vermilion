"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { ArchPhoto, photos } from "./Photo";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const items = [
  { n: "01", title: "Cold-pressed", body: "Squeezed slowly under pressure, never heated. Every vitamin and every bit of colour stays in the bottle." },
  { n: "02", title: "No added sugar", body: "Just fruit. The sweetness comes from strawberries picked ripe, not from a syrup tank." },
  { n: "03", title: "2 days fresh", body: "Made to order and shipped chilled. Drink within 48 hours of pressing, at its absolute best." },
];

export default function Benefits() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const els = gsap.utils.toArray<HTMLElement>(".benefit");
        gsap.set(els.slice(1), { opacity: 0, y: 40 });
        const tl = gsap.timeline({
          scrollTrigger: { trigger: root.current, start: "top top", end: "+=300%", pin: true, scrub: 0.6 },
        });
        tl.fromTo(".pin-bottle", { rotate: -8 }, { rotate: 8, duration: els.length * 2, ease: "none" }, 0);
        tl.to(".pin-progress", { scaleY: 1, duration: els.length * 2, ease: "none" }, 0);
        els.forEach((el, i) => {
          if (i > 0) tl.to(el, { opacity: 1, y: 0, duration: 0.6 }, i * 2);
          if (i < els.length - 1) tl.to(el, { opacity: 0, y: -40, duration: 0.6 }, i * 2 + 1.5);
        });
      });
    },
    { scope: root },
  );

  return (
    <section id="why" ref={root} className="relative flex min-h-dvh items-center justify-center overflow-hidden md:justify-start bg-berry text-white motion-reduce:py-24">
      <p className="absolute left-[6vw] top-8 text-xs font-bold uppercase tracking-[0.2em] text-white/80">Why Blendy</p>
      <div className="absolute right-[6vw] top-1/2 hidden h-40 w-1 -translate-y-1/2 overflow-hidden rounded bg-white/25 md:block motion-reduce:hidden">
        <div className="pin-progress h-full origin-top scale-y-0 bg-white" />
      </div>

      <ArchPhoto photo={photos.strawberry} className="pin-bottle absolute inset-x-0 mx-auto top-[12%] h-[34vh] shadow-[0_30px_40px_rgba(58,10,22,0.45)] md:inset-x-auto md:mx-0 md:left-[66%] md:-translate-x-1/2 md:top-1/2 md:h-[70vh] md:-translate-y-1/2 motion-reduce:hidden" />

      <div className="absolute inset-x-0 bottom-[8vh] grid px-[6vw] motion-reduce:static motion-reduce:gap-16 md:inset-x-auto md:bottom-auto md:left-0 md:top-1/2 md:w-[44%] md:-translate-y-1/2 md:pr-0">
        {items.map((it) => (
          <article key={it.n} className="benefit col-start-1 row-start-1 motion-reduce:col-auto motion-reduce:row-auto"
            data-first={it.n === "01" ? "" : undefined}>
            <span className="font-display text-xl text-white/70">{it.n}</span>
            <h2 className="font-display text-[clamp(2.75rem,7vw,6rem)] uppercase leading-[0.95]">{it.title}</h2>
            <p className="mt-3 max-w-sm text-base leading-relaxed text-white/90 md:text-lg">{it.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
