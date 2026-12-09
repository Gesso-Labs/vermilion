import Reveal from "./Reveal";
import SectionHeading from "./SectionHeading";

const steps = [
  { n: "01", title: "Describe", body: "Say what you want: a launch post, a pitch deck, a pricing page. Plain words are enough." },
  { n: "02", title: "The agent builds and checks", body: "It writes the design or the code, then screenshots its own result at mobile and desktop and refines." },
  { n: "03", title: "You own the code", body: "Everything is a folder on your computer. Open it in any editor, commit it, ship it anywhere." },
];

export default function Steps() {
  return (
    <section id="how" className="border-t border-line">
      <div className="mx-auto max-w-[1200px] px-6 py-24 sm:py-32">
        <SectionHeading eyebrow="How it works" title="From a sentence to a shipped page." />
        <ol className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-3">
          {steps.map((s, i) => (
            <Reveal as="li" key={s.n} delay={i * 100} className="bg-ink p-8 sm:p-10">
              <span className="font-mono text-xs text-mute">{s.n}</span>
              <h3 className="mt-16 text-2xl font-semibold tracking-[-0.03em] text-balance">{s.title}</h3>
              <p className="mt-3 text-[15px] leading-6 text-mute text-pretty">{s.body}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
