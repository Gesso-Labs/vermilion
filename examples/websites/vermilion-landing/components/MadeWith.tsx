import Reveal from "./Reveal";
import SectionHeading from "./SectionHeading";

const frame = "relative overflow-hidden rounded-xl border border-line-strong";

export default function MadeWith() {
  return (
    <section id="made" className="border-t border-line">
      <div className="mx-auto max-w-[1200px] px-6 py-24 sm:py-32">
        <SectionHeading eyebrow="Made with Vermilion" title="Every format, one studio." />
        <div className="mt-16 grid grid-cols-2 items-end gap-x-4 gap-y-10 lg:grid-cols-4">
          {/* feed post */}
          <Reveal>
            <div className={`${frame} aspect-square bg-[#f4ece1] p-4 text-zinc-900 sm:p-5`}>
              <p className="text-[10px] font-medium uppercase tracking-widest">Ember</p>
              <p className="absolute bottom-4 left-4 right-4 text-2xl sm:bottom-5 sm:left-5 sm:right-5 sm:text-3xl font-semibold leading-[0.95] tracking-[-0.04em]">Fresh roast, Fridays.</p>
            </div>
            <p className="mt-3 text-xs text-mute">Feed post · 1080×1080</p>
          </Reveal>
          {/* story */}
          <Reveal delay={80}>
            <div className={`${frame} mx-auto aspect-[9/16] max-w-[160px] bg-gradient-to-b from-zinc-800 to-zinc-950 p-4 lg:max-w-[180px]`}>
              <p className="text-[10px] uppercase tracking-widest text-mute">Story</p>
              <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 text-2xl font-semibold leading-[0.95] tracking-[-0.04em]">Open late tonight.</p>
              <span className="absolute inset-x-4 bottom-6 rounded-full bg-white py-1.5 text-center text-[10px] font-medium text-ink">Visit</span>
            </div>
            <p className="mt-3 text-xs text-mute lg:text-left">Story · 1080×1920</p>
          </Reveal>
          {/* slide */}
          <Reveal delay={160}>
            <div className={`${frame} aspect-video bg-ink p-4`}>
              <p className="font-mono text-[10px] text-mute">02 / 12</p>
              <p className="mt-3 text-sm font-semibold leading-none tracking-[-0.03em] sm:text-xl">Revenue, up 3×</p>
              <div className="absolute inset-x-4 bottom-4 flex items-end gap-1.5">
                {[16, 24, 32, 48].map((h) => (
                  <span key={h} style={{ height: h }} className="flex-1 rounded-sm bg-white/20 last:bg-white" />
                ))}
              </div>
            </div>
            <p className="mt-3 text-xs text-mute">Slide · 1920×1080</p>
          </Reveal>
          {/* landing page */}
          <Reveal delay={240}>
            <div className={`${frame} aspect-[4/3] bg-white text-zinc-900`}>
              <div className="flex h-5 items-center gap-1 border-b border-zinc-200 bg-zinc-100 px-2">
                <span className="size-1 rounded-full bg-zinc-300" />
                <span className="size-1 rounded-full bg-zinc-300" />
                <span className="size-1 rounded-full bg-zinc-300" />
              </div>
              <div className="p-3 sm:p-4">
                <p className="text-base font-semibold sm:text-xl leading-[0.95] tracking-[-0.04em]">Ship it<br />today.</p>
                <span className="mt-3 inline-block rounded-full bg-zinc-900 px-3 py-1 text-[9px] font-medium text-white">Start</span>
                <div className="mt-3 grid grid-cols-3 gap-1.5">
                  <span className="h-6 rounded bg-zinc-100" />
                  <span className="h-6 rounded bg-zinc-100" />
                  <span className="h-6 rounded bg-zinc-100" />
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs text-mute">Landing page · Next.js</p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
