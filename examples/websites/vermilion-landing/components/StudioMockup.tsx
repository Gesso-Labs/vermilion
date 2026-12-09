const steps = [
  { group: "Read 2 files", detail: "app/page.tsx · globals.css", done: true },
  { group: "Edited hero.tsx", detail: "+42 −6", done: true },
  { group: "Looked at the site", detail: "390 · 834 · 1440", done: true },
];

export default function StudioMockup() {
  return (
    <div
      role="img"
      aria-label="The Vermilion studio: an agent panel on the left and a live website preview on the right"
      className="overflow-hidden rounded-2xl border border-line-strong bg-panel"
    >
      {/* window chrome */}
      <div className="flex h-10 items-center gap-2 border-b border-line px-4">
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="size-2.5 rounded-full bg-white/15" />
        <span className="ml-3 text-xs text-mute">Studio · acme-landing</span>
      </div>

      <div className="grid md:grid-cols-[320px_1fr]">
        {/* agent panel */}
        <div className="flex flex-col gap-4 border-b border-line p-4 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between text-xs text-mute">
            <span className="font-medium text-white">Agent</span>
            <span className="rounded-full border border-line px-2 py-0.5">omp</span>
          </div>
          <div className="rounded-xl border border-line bg-white/[0.03] p-3 text-[13px] leading-5 text-zinc-200">
            Make a landing page for a coffee roaster. Warm, minimal, one bold headline.
          </div>
          <ul className="flex flex-col gap-2">
            {steps.map((s) => (
              <li key={s.group} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2 text-xs">
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-white/50" />
                <span className="font-medium text-white">{s.group}</span>
                <span className="ml-auto truncate text-mute">{s.detail}</span>
              </li>
            ))}
          </ul>
          <p className="text-[13px] leading-5 text-zinc-300">
            Hero looks cramped at 390. Tightening the headline and stacking the buttons
            <span aria-hidden className="caret ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 bg-vermilion" />
          </p>
          <div className="mt-auto hidden rounded-xl border border-line px-3 py-2.5 text-xs text-mute md:block">
            Ask the agent…
          </div>
        </div>

        {/* preview */}
        <div className="flex min-w-0 flex-col">
          <div className="flex h-12 items-center justify-between gap-3 border-b border-line px-4">
            <div className="flex rounded-full border border-line p-0.5 text-xs">
              <span className="rounded-full bg-white px-3 py-1 font-medium text-ink">Preview</span>
              <span className="px-3 py-1 text-mute">Code</span>
            </div>
            <div className="hidden gap-1 text-xs text-mute sm:flex">
              <span className="rounded-md px-2 py-1">390</span>
              <span className="rounded-md px-2 py-1">834</span>
              <span className="rounded-md bg-white/10 px-2 py-1 text-white">1440</span>
            </div>
          </div>
          <div className="flex flex-1 items-center justify-center p-4 sm:p-6">
            <div className="w-full overflow-hidden rounded-lg border border-line-strong bg-white text-zinc-900">
              <div className="flex h-8 items-center gap-2 border-b border-zinc-200 bg-zinc-100 px-3">
                <span className="size-2 rounded-full bg-zinc-300" />
                <span className="size-2 rounded-full bg-zinc-300" />
                <span className="size-2 rounded-full bg-zinc-300" />
                <span className="mx-auto rounded bg-white px-8 py-0.5 text-[10px] text-zinc-500">localhost:3000</span>
              </div>
              <div className="bg-[#f4ece1] px-6 py-8 sm:px-10 sm:py-12">
                <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-widest text-zinc-600">
                  <span>Ember Roasters</span>
                  <span className="hidden gap-4 sm:flex"><span>Beans</span><span>Visit</span><span>Cart</span></span>
                </div>
                <h3 className="mt-8 max-w-[14ch] text-3xl font-semibold leading-[0.95] tracking-[-0.04em] text-balance sm:text-5xl">
                  Roasted slow. Poured fast.
                </h3>
                <div className="mt-6 flex gap-2">
                  <span className="rounded-full bg-zinc-900 px-4 py-2 text-[11px] font-medium text-white">Shop beans</span>
                  <span className="rounded-full border border-zinc-400 px-4 py-2 text-[11px] font-medium">Our story</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
