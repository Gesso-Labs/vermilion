import type { Metadata } from "next";
import { OrdersTable } from "@/components/orders-table";
import { PageHeader } from "@/components/page-header";
import { getOrders } from "@/lib/data";
import { formatCurrency } from "@/lib/format";

export const metadata: Metadata = { title: "Orders" };

export default function OrdersPage() {
  const orders = getOrders();
  const paid = orders.filter((o) => o.status === "paid");
  const collected = paid.reduce((sum, o) => sum + o.amount, 0);
  const open = orders.filter((o) => o.status === "pending").reduce((sum, o) => sum + o.amount, 0);
  const summary = [
    { label: "Collected", value: formatCurrency(collected) },
    { label: "Awaiting payment", value: formatCurrency(open) },
    { label: "Paid orders", value: `${paid.length} of ${orders.length}` },
  ];
  return (
    <>
      <PageHeader title="Orders" description="Every order and its payment status, newest first." />
      <dl className="mb-6 grid gap-4 sm:grid-cols-3">
        {summary.map((s) => (
          <div key={s.label} className="rounded-xl border border-zinc-200 bg-white px-5 py-4 shadow-xs">
            <dt className="text-sm text-zinc-500">{s.label}</dt>
            <dd className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      <OrdersTable orders={orders} />
    </>
  );
}
