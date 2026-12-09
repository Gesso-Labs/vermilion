"use client";

import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { OrdersList } from "@/components/orders-list";
import { Pagination } from "@/components/pagination";
import { ORDER_STATUSES, type Order, type OrderStatus } from "@/lib/data";
import { settingsStore, useStore } from "@/lib/store";

/** Orders with a status filter and pagination (page size from Settings). */
export function OrdersTable({ orders }: { orders: Order[] }) {
  const { rowsPerPage } = useStore(settingsStore);
  const [status, setStatus] = useState<OrderStatus | "all">("all");
  const [page, setPage] = useState(1);

  const filters = [
    { value: "all" as const, label: "All", count: orders.length },
    ...ORDER_STATUSES.map((s) => ({ value: s, label: s, count: orders.filter((o) => o.status === s).length })),
  ];
  const rows = status === "all" ? orders : orders.filter((o) => o.status === status);
  const pages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const current = Math.min(page, pages);

  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <div className="overflow-x-auto border-b border-zinc-100 p-3">
        <div role="group" aria-label="Filter by status" className="flex gap-1">
          {filters.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={status === f.value}
              onClick={() => {
                setStatus(f.value);
                setPage(1);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium capitalize transition-colors ${
                status === f.value ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              {f.label}
              <span className={`text-xs tabular-nums ${status === f.value ? "text-zinc-300" : "text-zinc-400"}`}>{f.count}</span>
            </button>
          ))}
        </div>
      </div>
      {rows.length ? (
        <OrdersList orders={rows.slice((current - 1) * rowsPerPage, current * rowsPerPage)} />
      ) : (
        <EmptyState
          title={`No ${status} orders`}
          description="Nothing to show with this filter right now."
          action={
            <button
              type="button"
              onClick={() => setStatus("all")}
              className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3.5 text-sm font-medium hover:bg-zinc-50"
            >
              Show all orders
            </button>
          }
        />
      )}
      <Pagination page={current} pages={pages} total={rows.length} pageSize={rowsPerPage} label="orders" onPage={setPage} />
    </div>
  );
}
