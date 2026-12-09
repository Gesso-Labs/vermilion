"use client";

import { useState } from "react";
import { ArchPhoto, photos } from "./Photo";

const flavours = [
  { id: "strawberry", name: "Strawberry", bg: "#ffc9d4", ink: "#9f1239", note: "Sun-ripe berries, a squeeze of lemon. The original.", cal: "142 kcal" },
  { id: "mango", name: "Mango", bg: "#ffe19a", ink: "#9a4a00", note: "Alphonso mango with a hint of passionfruit. Pure sunshine.", cal: "156 kcal" },
  { id: "matcha", name: "Matcha", bg: "#d7ecb0", ink: "#355a14", note: "Ceremonial matcha, banana and oat. Calm, but awake.", cal: "128 kcal" },
];

export default function Flavours() {
  const [i, setI] = useState(0);
  const f = flavours[i];
  const go = (d: number) => setI((i + d + flavours.length) % flavours.length);

  return (
    <section
      id="flavours"
      className="relative overflow-hidden px-[6vw] py-20 transition-colors duration-700 md:py-28"
      style={{ backgroundColor: f.bg, color: f.ink }}
    >
      <div className="flex items-end justify-between">
        <h2 className="font-display text-[clamp(3rem,9vw,8rem)] uppercase leading-[0.9]">Pick your<br />flavour</h2>
        <div className="flex gap-3">
          {["←", "→"].map((a, k) => (
            <button
              key={a}
              onClick={() => go(k ? 1 : -1)}
              aria-label={k ? "Next flavour" : "Previous flavour"}
              className="grid size-12 place-items-center rounded-full border-2 border-current text-xl transition hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 md:size-14"
            >
              {a}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-10 grid items-center gap-8 md:grid-cols-2">
        <div className="relative flex h-[52vh] items-end justify-center md:h-[62vh]">
          <div className="absolute inset-x-[10%] bottom-0 top-[8%] rounded-t-full bg-white/40" />
          {flavours.map((x, k) => (
            <ArchPhoto
              key={x.id}
              photo={photos[x.id as "strawberry" | "mango" | "matcha"]}
              className={`absolute inset-x-0 mx-auto bottom-2 h-[92%] shadow-[0_24px_30px_rgba(0,0,0,0.2)] transition-all duration-700 ease-out motion-reduce:transition-none ${
                k === i ? "translate-x-0 scale-100 opacity-100" : k < i ? "-translate-x-1/2 scale-75 opacity-0" : "translate-x-1/2 scale-75 opacity-0"
              }`}
            />
          ))}
        </div>
        <div aria-live="polite">
          <p className="font-display text-[clamp(3.5rem,8vw,7rem)] uppercase leading-none">{f.name}</p>
          <p className="mt-4 max-w-md text-lg leading-relaxed md:text-xl">{f.note}</p>
          <p className="mt-6 text-sm font-bold uppercase tracking-[0.2em]">{f.cal} · 350 ml</p>
          <div className="mt-8 flex gap-2" role="tablist" aria-label="Flavours">
            {flavours.map((x, k) => (
              <button
                key={x.id}
                role="tab"
                aria-selected={k === i}
                aria-label={x.name}
                onClick={() => setI(k)}
                className={`h-2.5 rounded-full bg-current transition-all ${k === i ? "w-12" : "w-2.5 opacity-40"}`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
