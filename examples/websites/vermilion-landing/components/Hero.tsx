import GetStarted from "./GetStarted";
import Reveal from "./Reveal";
import StudioMockup from "./StudioMockup";

const proof = ["Works with omp and Claude Agent", "MIT licensed", "Runs locally"];

export default function Hero() {
  return (
    <section id="top" className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[640px] bg-[radial-gradient(60%_60%_at_50%_0%,rgba(255,255,255,0.07),transparent)]"
      />
      <div className="relative mx-auto max-w-[1200px] px-6 pb-24 pt-16 sm:pt-24">
        <div className="mx-auto flex max-w-[880px] flex-col items-center text-center">
          <Reveal>
            <p className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-xs text-mute">
              <span aria-hidden className="pulse-dot size-1.5 rounded-full bg-vermilion" />
              Free and open source
            </p>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="mt-6 text-[44px] font-semibold leading-[0.98] tracking-[-0.045em] text-balance sm:text-7xl lg:text-[88px]">
              Design it.
              <br />
              Build it.
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mx-auto mt-6 max-w-[560px] text-lg leading-7 text-mute text-balance">
              One open-source studio, with the AI agent you already use.
            </p>
          </Reveal>
          <Reveal delay={240} className="mt-10 w-full">
            <GetStarted align="center" />
          </Reveal>
          <Reveal delay={320}>
            <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-[13px] text-mute">
              {proof.map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <svg aria-hidden viewBox="0 0 16 16" className="size-3.5 text-white" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M3 8.5l3.2 3L13 4.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {p}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
        <Reveal delay={400} className="mt-16">
          <StudioMockup />
        </Reveal>
      </div>
    </section>
  );
}
