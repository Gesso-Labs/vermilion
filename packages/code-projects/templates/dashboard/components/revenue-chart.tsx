import type { MonthRevenue } from "@/lib/data";
import { formatCompact, formatCurrency, formatMonth } from "@/lib/format";

/** A round axis maximum above `value`: 1, 2, 2.5 or 5 times a power of ten, times `ticks`. */
function niceMax(value: number, ticks: number): number {
  const raw = value / ticks;
  const power = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  return step * ticks;
}

/**
 * Monthly revenue as an area chart, drawn in SVG from the data. The plot stretches to its box; labels are HTML so
 * they stay crisp at any width. Screen readers get the numbers as a table.
 */
export function RevenueChart({ data }: { data: MonthRevenue[] }) {
  const ticks = 4;
  const max = niceMax(Math.max(...data.map((d) => d.revenue), 1), ticks);
  const points = data.map((d, i) => ({
    x: data.length > 1 ? (i / (data.length - 1)) * 100 : 50,
    y: 100 - (d.revenue / max) * 100,
  }));
  const line = points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
  const area = `${line} L100 100 L0 100 Z`;
  const last = points.at(-1);
  const total = data.reduce((sum, d) => sum + d.revenue, 0);

  if (!data.length) {
    return <p className="px-5 py-16 text-center text-sm text-zinc-500">No revenue recorded yet.</p>;
  }

  return (
    <figure className="flex flex-1 flex-col px-5 pt-5 pb-4">
      <figcaption className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{formatCurrency(total)}</span>
        <span className="text-xs text-zinc-500">
          {formatMonth(data[0]?.month ?? "")} – {formatMonth(data.at(-1)?.month ?? "")}, last {data.length} months
        </span>
      </figcaption>
      <div className="flex min-h-56 flex-1 gap-3 sm:min-h-64">
        <div aria-hidden="true" className="relative w-10 shrink-0 text-right text-[11px] text-zinc-400 tabular-nums">
          {Array.from({ length: ticks + 1 }, (_, i) => (
            <span key={i} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / ticks) * 100}%` }}>
              {formatCompact(max - (max / ticks) * i)}
            </span>
          ))}
        </div>
        <div className="relative flex-1">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(24 24 27)" stopOpacity="0.16" />
                <stop offset="100%" stopColor="rgb(24 24 27)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {Array.from({ length: ticks + 1 }, (_, i) => (
              <line
                key={i}
                x1="0"
                x2="100"
                y1={(i / ticks) * 100}
                y2={(i / ticks) * 100}
                stroke="rgb(228 228 231)"
                strokeDasharray={i === ticks ? undefined : "3 4"}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path d={area} fill="url(#revenue-fill)" />
            <path d={line} fill="none" stroke="rgb(24 24 27)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {last ? (
            <span
              aria-hidden="true"
              className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-zinc-900 shadow"
              style={{ left: `${last.x}%`, top: `${last.y}%` }}
            />
          ) : null}
        </div>
      </div>
      <div aria-hidden="true" className="mt-2 ml-13 flex justify-between text-[11px] text-zinc-400">
        {data.map((d, i) => (
          <span key={d.month} className={i % 2 ? "max-sm:invisible" : undefined}>
            {formatMonth(d.month)}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Revenue by month</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Revenue</th>
            <th scope="col">Orders</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <th scope="row">{d.month}</th>
              <td>{formatCurrency(d.revenue)}</td>
              <td>{d.orders}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
