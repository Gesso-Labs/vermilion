import Link from "next/link";

export function Cta() {
  return (
    <section aria-labelledby="cta-title" className="px-6 pb-24">
      <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-3xl bg-zinc-900 px-6 py-16 text-center text-white sm:px-16 sm:py-20">
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[radial-gradient(50%_90%_at_50%_0%,rgba(255,255,255,0.16),transparent)]"
        />
        <h2 id="cta-title" className="mx-auto max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          Ready for a calmer launch?
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-lg leading-8 text-zinc-300">Start free today and bring your team along when you are ready.</p>
        <Link
          href="/pricing"
          className="mt-10 inline-flex h-11 items-center rounded-full bg-white px-6 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-200"
        >
          Get started
        </Link>
      </div>
    </section>
  );
}
