import Link from "next/link";
import { ArrowRightIcon } from "@/components/icons";
import { site } from "@/lib/site";

const bars = [38, 52, 44, 68, 60, 76, 58, 84, 72, 90, 80, 96];

/** A product preview drawn with CSS: a browser window with a sidebar, stat cards and a chart. */
function ProductPreview() {
  return (
    <div aria-hidden="true" className="rounded-2xl border border-zinc-200 bg-white/70 p-2 shadow-[0_40px_100px_-40px_rgba(24,24,27,0.35)]">
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
        <div className="flex items-center gap-2 border-b border-zinc-200 bg-white px-4 py-3">
          <span className="size-2.5 rounded-full bg-zinc-200" />
          <span className="size-2.5 rounded-full bg-zinc-200" />
          <span className="size-2.5 rounded-full bg-zinc-200" />
          <span className="mx-auto h-5 w-40 rounded-md bg-zinc-100 sm:w-64" />
        </div>
        <div className="grid grid-cols-12 gap-4 p-4 sm:p-6">
          <div className="col-span-3 hidden space-y-3 pt-1 sm:block">
            <span className="block h-3 w-3/4 rounded-full bg-zinc-900/80" />
            <span className="block h-3 w-1/2 rounded-full bg-zinc-200" />
            <span className="block h-3 w-2/3 rounded-full bg-zinc-200" />
            <span className="block h-3 w-1/2 rounded-full bg-zinc-200" />
            <span className="block h-3 w-3/5 rounded-full bg-zinc-200" />
          </div>
          <div className="col-span-12 space-y-4 sm:col-span-9">
            <div className="grid grid-cols-3 gap-3">
              {["w-10", "w-14", "w-12"].map((width) => (
                <div key={width} className="rounded-lg border border-zinc-200 bg-white p-3">
                  <span className={`block h-2 ${width} rounded-full bg-zinc-200`} />
                  <span className="mt-3 block h-4 w-16 rounded-full bg-zinc-800" />
                </div>
              ))}
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="flex h-36 items-end gap-1.5 sm:h-44 sm:gap-2">
                {bars.map((height, i) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed decorative list
                    key={i}
                    className="flex-1 rounded-t-md bg-linear-to-t from-zinc-900 to-zinc-500"
                    style={{ height: `${height}%` }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,var(--color-zinc-100)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-zinc-100)_1px,transparent_1px)] mask-[radial-gradient(70%_60%_at_50%_0%,black,transparent)] bg-size-[56px_56px]"
      />
      <div className="mx-auto max-w-6xl px-6 pt-20 pb-16 text-center sm:pt-28">
        <p className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-500" />
          New: shared workspaces for teams
        </p>
        <h1 id="hero-title" className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
          {site.tagline}
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-pretty text-zinc-600">{site.description}</p>
        <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/pricing"
            className="inline-flex h-11 items-center rounded-full bg-zinc-900 px-6 text-sm font-medium text-white transition-colors hover:bg-zinc-700"
          >
            Get started for free
          </Link>
          <Link
            href="/#features"
            className="group inline-flex h-11 items-center gap-2 rounded-full border border-zinc-200 bg-white px-6 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-50"
          >
            See how it works
            <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        <p className="mt-4 text-sm text-zinc-500">Free for small teams. No credit card required.</p>
      </div>
      <div className="mx-auto max-w-5xl px-6 pb-24">
        <ProductPreview />
      </div>
    </section>
  );
}
