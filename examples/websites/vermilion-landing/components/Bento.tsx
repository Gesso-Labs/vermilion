import type { ReactNode } from "react";
import Reveal from "./Reveal";
import SectionHeading from "./SectionHeading";

type Card = { title: string; body: string; span: string; art: ReactNode };

const bar = "h-2 rounded-full bg-white/10";

const cards: Card[] = [
  {
    title: "Canvas designs",
    body: "Social posts, ads, slides and print, drawn as real layers you can still edit.",
    span: "lg:col-span-4",
    art: (
      <div className="relative h-40 overflow-hidden rounded-lg border border-line bg-white/[0.02]">
        <div className="absolute left-6 top-6 h-24 w-20 rounded-md border border-line-strong" />
        <div className="absolute left-14 top-10 h-24 w-32 rounded-md border border-line-strong bg-ink" />
        <div className="absolute left-[88px] top-14 h-2 w-16 rounded-full bg-white/70" />
        <div className="absolute left-[88px] top-[76px] h-2 w-10 rounded-full bg-white/20" />
        <div className="absolute left-[184px] top-6 size-2 rounded-full bg-vermilion" />
      </div>
    ),
  },
  {
    title: "Real websites",
    body: "Next.js and Tailwind, not a locked-in builder. Clean components you would write yourself.",
    span: "lg:col-span-2",
    art: (
      <pre className="h-40 overflow-hidden rounded-lg border border-line bg-white/[0.02] p-4 font-mono text-[11px] leading-5 text-mute">
        {`export default function Hero() {\n  return (\n    <section className="px-6">\n      <h1>Design it.</h1>\n    </section>\n  );\n}`}
      </pre>
    ),
  },
  {
    title: "Web apps",
    body: "Screens, state and seed data, wired together and persisted locally.",
    span: "lg:col-span-2",
    art: (
      <div className="h-40 rounded-lg border border-line bg-white/[0.02] p-4">
        <div className="flex gap-2">
          <div className="h-24 w-10 rounded-md border border-line" />
          <div className="flex flex-1 flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5">
                <span className="size-1.5 rounded-full bg-white/40" />
                <span className={`${bar} flex-1`} />
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
  },
  {
    title: "Live preview at three widths",
    body: "Mobile, tablet and desktop side by side, updating as the agent works.",
    span: "lg:col-span-4",
    art: (
      <div className="flex h-40 items-end justify-center gap-4 rounded-lg border border-line bg-white/[0.02] px-6 pt-6">
        {[
          ["w-14 h-24", "390"],
          ["w-28 h-28", "834"],
          ["w-48 h-32", "1440"],
        ].map(([s, l]) => (
          <div key={l} className="flex flex-col items-center gap-1.5">
            <div className={`${s} rounded-t-md border border-b-0 border-line-strong p-2`}>
              <div className="h-1.5 w-1/2 rounded-full bg-white/60" />
              <div className="mt-1.5 h-1.5 w-3/4 rounded-full bg-white/15" />
            </div>
            <span className="pb-1 font-mono text-[10px] text-mute">{l}</span>
          </div>
        ))}
      </div>
    ),
  },
  {
    title: "The agent checks its own work",
    body: "It looks at screenshots, spots overflow and awkward wraps, and fixes them before you do.",
    span: "lg:col-span-3",
    art: (
      <ul className="flex h-40 flex-col justify-center gap-2 rounded-lg border border-line bg-white/[0.02] p-4 text-xs">
        {["Looked at the site · 390", "Hero wraps badly, fixing", "Looked at the site · 1440"].map((t, i) => (
          <li key={t} className="flex items-center gap-2 rounded-md border border-line px-3 py-2 text-zinc-300">
            <span className={`size-1.5 rounded-full ${i === 1 ? "bg-vermilion" : "bg-white/40"}`} />
            {t}
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: "Your files, on disk",
    body: "Every project is a plain folder. No account, no cloud, no export step.",
    span: "lg:col-span-3",
    art: (
      <pre className="h-40 overflow-hidden rounded-lg border border-line bg-white/[0.02] p-4 font-mono text-[11px] leading-5 text-mute">
        {`~/vermilion/projects/\n├─ coffee-landing/\n│  ├─ app/\n│  └─ components/\n└─ launch-post/\n   └─ design.html`}
      </pre>
    ),
  },
];

export default function Bento() {
  return (
    <section id="features" className="border-t border-line">
      <div className="mx-auto max-w-[1200px] px-6 py-24 sm:py-32">
        <SectionHeading
          eyebrow="Features"
          title="One studio for everything you make."
          body="Designs and code live side by side, driven by the same agent."
        />
        <div className="mt-16 grid grid-cols-1 gap-4 lg:grid-cols-6">
          {cards.map((c, i) => (
            <Reveal key={c.title} delay={(i % 3) * 80} className={`${c.span} flex min-w-0 flex-col rounded-2xl border border-line bg-panel p-6`}>
              {c.art}
              <h3 className="mt-6 text-lg font-semibold tracking-[-0.02em]">{c.title}</h3>
              <p className="mt-2 text-[15px] leading-6 text-mute text-pretty">{c.body}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
