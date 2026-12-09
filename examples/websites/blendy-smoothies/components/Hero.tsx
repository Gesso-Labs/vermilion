"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { ArchPhoto, BerryPhoto, photos } from "./Photo";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const berries = [
  { cls: "left-[6%] top-[18%] w-16 md:w-28", rot: -18, depth: 0.5, pos: "20% 30%" },
  { cls: "right-[8%] top-[14%] w-14 md:w-24", rot: 24, depth: 0.8, pos: "75% 25%" },
  { cls: "left-[16%] bottom-[14%] w-20 md:w-36", rot: 12, depth: 1.2, pos: "40% 70%" },
  { cls: "right-[14%] bottom-[18%] w-16 md:w-28", rot: -28, depth: 0.6, pos: "80% 75%" },
  { cls: "left-[42%] top-[8%] w-10 md:w-14", rot: 40, depth: 1, pos: "55% 50%" },
];

export default function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(".hero-word", { yPercent: 40, opacity: 0, duration: 1.2, ease: "power4.out" });
        gsap.from(".hero-bottle", { y: 120, opacity: 0, duration: 1.2, delay: 0.2, ease: "power4.out" });
        gsap.from(".hero-copy", { y: 24, opacity: 0, duration: 0.9, delay: 0.6, stagger: 0.1 });
        gsap.utils.toArray<HTMLElement>(".berry").forEach((el, i) => {
          const d = berries[i].depth;
          gsap.from(el, { scale: 0, opacity: 0, duration: 1, delay: 0.4 + i * 0.1, ease: "back.out(1.6)" });
          gsap.to(el.firstElementChild, {
            y: -16 * d - 8,
            rotate: berries[i].rot + 10,
            duration: 2.5 + i * 0.4,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
          });
          gsap.to(el, {
            yPercent: -60 * d,
            ease: "none",
            scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
          });
        });
        gsap.to(".hero-word", {
          yPercent: -18,
          ease: "none",
          scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
        });
        gsap.to(".hero-bottle", {
          yPercent: 12,
          rotate: 6,
          ease: "none",
          scrollTrigger: { trigger: root.current, start: "top top", end: "bottom top", scrub: true },
        });
      });
    },
    { scope: root },
  );

  return (
    <section ref={root} className="relative flex min-h-dvh flex-col overflow-hidden bg-[#ffc9d4]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_55%,#fff1f3_0%,transparent_60%)]" />
      <header className="relative z-30 flex items-center justify-between px-[6vw] pt-6">
        <span className="font-display text-2xl tracking-wide text-berry">BLENDY</span>
        <nav className="flex items-center gap-6 text-sm font-semibold">
          <a href="#flavours" className="hidden hover:text-berry sm:block">Flavours</a>
          <a href="#why" className="hidden hover:text-berry sm:block">Why Blendy</a>
          <a href="#order" className="rounded-full bg-deep px-5 py-2.5 text-white transition hover:bg-berry focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep">
            Order
          </a>
        </nav>
      </header>

      <h1
        aria-label="Strawberry"
        className="hero-word pointer-events-none absolute inset-x-0 top-[20%] z-0 select-none text-center font-display text-[19.5vw] uppercase leading-[0.9] text-berry md:top-[16%]"
      >
        Strawberry
      </h1>

      {berries.map((b, i) => (
        <div key={i} className={`berry absolute z-10 ${b.cls}`}>
          <div style={{ transform: `rotate(${b.rot}deg)` }} className="rounded-full shadow-[0_14px_20px_rgba(159,18,57,0.35)]">
            <BerryPhoto position={b.pos} />
          </div>
        </div>
      ))}

      <div className="relative z-20 flex flex-1 items-end justify-center pb-16 pt-[34vh] md:pb-0 md:pt-[26vh]">
        <ArchPhoto
          photo={photos.hero}
          priority
          className="hero-bottle h-[52vh] min-h-[320px] shadow-[0_30px_40px_rgba(159,18,57,0.3)] md:h-[64vh]"
        />
      </div>

      <div className="absolute bottom-8 left-[6vw] z-30 max-w-[11rem] md:max-w-xs">
        <p className="hero-copy text-sm font-medium leading-snug md:text-lg">
          Cold-pressed with 14 whole strawberries per bottle. Nothing else.
        </p>
      </div>
      <div className="absolute bottom-8 right-[6vw] z-30 text-right">
        <a href="#order" className="hero-copy inline-block rounded-full bg-berry px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-berry/30 transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-deep md:px-8 md:text-base">
          Order a case →
        </a>
      </div>
    </section>
  );
}
