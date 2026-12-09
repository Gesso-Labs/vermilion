import GetStarted from "./GetStarted";
import Reveal from "./Reveal";

export default function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="border-t border-line">
      <div className="mx-auto flex max-w-[1200px] flex-col items-center px-6 py-24 text-center sm:py-32">
        <Reveal>
          <h2 id="cta-title" className="text-4xl font-semibold leading-[1] tracking-[-0.045em] text-balance sm:text-6xl">
            Start designing in four commands.
          </h2>
        </Reveal>
        <Reveal delay={100} className="mt-10 w-full">
          <GetStarted align="center" />
        </Reveal>
      </div>
    </section>
  );
}
