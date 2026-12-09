import type { CustomerStatus, OrderStatus } from "@/lib/data";

const STYLES: Record<CustomerStatus | OrderStatus, string> = {
  active: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  paid: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  trial: "bg-sky-50 text-sky-700 ring-sky-600/20",
  pending: "bg-amber-50 text-amber-800 ring-amber-600/25",
  churned: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
  refunded: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
  failed: "bg-red-50 text-red-700 ring-red-600/20",
};

export function StatusBadge({ status }: { status: CustomerStatus | OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${STYLES[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current opacity-70" />
      {status}
    </span>
  );
}
