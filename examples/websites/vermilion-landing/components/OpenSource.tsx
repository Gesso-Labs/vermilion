import Reveal from "./Reveal";
import SectionHeading from "./SectionHeading";

export default function OpenSource() {
  return (
    <section id="open-source" className="border-t border-line">
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-12 px-6 py-24 sm:py-32 lg:grid-cols-2 lg:gap-16">
        <SectionHeading
          eyebrow="Open source"
          title="Free, MIT licensed, yours."
          body="No subscription and no lock-in. Bring omp or your own Claude API key, and everything runs on your machine."
        />
        <Reveal delay={120} className="flex flex-col gap-4">
          <div className="rounded-2xl border border-line bg-panel p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold tracking-[-0.02em]">MIT License</h3>
              <span className="rounded-full border border-line px-2.5 py-1 font-mono text-xs text-mute">LICENSE</span>
            </div>
            <p className="mt-3 text-[15px] leading-6 text-mute">
              Use it, fork it, ship it commercially. Keep the copyright notice and you are done.
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-panel p-6">
            <h3 className="text-lg font-semibold tracking-[-0.02em]">Contribute</h3>
            <p className="mt-3 text-[15px] leading-6 text-mute">
              Found a bug or want a new format? Open an issue or send a pull request. Small, focused changes get reviewed fastest.
            </p>
            <a
              href="https://github.com/vermilion-studio/vermilion/issues"
              className="mt-4 inline-block border-b border-vermilion pb-0.5 text-sm font-medium"
            >
              Open an issue
            </a>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
