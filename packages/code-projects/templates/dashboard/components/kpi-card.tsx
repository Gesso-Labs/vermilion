import { TrendIcon } from "@/components/icons";
import type { Kpi } from "@/lib/data";
import { formatChange, formatCurrency, formatNumber } from "@/lib/format";

export function KpiCard({ kpi }: { kpi: Kpi }) {
  const value = kpi.format === "currency" ? formatCurrency(kpi.value) : formatNumber(kpi.value);
  const up = (kpi.change ?? 0) >= 0;
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
      <p className="text-sm font-medium text-zinc-500">{kpi.label}</p>
      <p className="mt-2 text-xl font-semibold sm:text-2xl tracking-tight text-zinc-900 tabular-nums">{value}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {kpi.change === null ? null : (
          <span
            className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium tabular-nums ${
              up ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
            }`}
          >
            <TrendIcon up={up} className="size-3" />
            {formatChange(kpi.change)}
            <span className="sr-only"> compared with last month</span>
          </span>
        )}
        <span className="text-zinc-500">{kpi.hint}</span>
      </div>
    </div>
  );
}
