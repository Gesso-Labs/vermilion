/** Shown while a screen loads: the shape of a page, gently pulsing. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse">
      <div className="mb-6 h-7 w-48 rounded-lg bg-zinc-200" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-xl border border-zinc-200 bg-white" />
        ))}
      </div>
      <div className="mt-6 h-80 rounded-xl border border-zinc-200 bg-white" />
    </div>
  );
}
