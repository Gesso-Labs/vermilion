"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { SearchIcon, SortIcon } from "@/components/icons";
import { Pagination } from "@/components/pagination";
import { StatusBadge } from "@/components/status-badge";
import { CUSTOMER_STATUSES, type Customer, type CustomerStatus } from "@/lib/data";
import { formatCurrency, formatDate, initials } from "@/lib/format";
import { settingsStore, useStore } from "@/lib/store";

type SortKey = "name" | "company" | "plan" | "status" | "mrr" | "joinedAt";
type Direction = "ascending" | "descending";

const COLUMNS: { key: SortKey; label: string; className?: string; numeric?: boolean }[] = [
  { key: "name", label: "Customer" },
  { key: "company", label: "Company", className: "hidden md:table-cell" },
  { key: "plan", label: "Plan", className: "hidden sm:table-cell" },
  { key: "status", label: "Status", className: "hidden sm:table-cell" },
  { key: "mrr", label: "MRR", numeric: true },
  { key: "joinedAt", label: "Joined", className: "hidden lg:table-cell" },
];

function compare(a: Customer, b: Customer, key: SortKey): number {
  const x = a[key];
  const y = b[key];
  return typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
}

/** Searchable, filterable, sortable customer table with pagination (page size from Settings). */
export function CustomersTable({ customers, initialQuery }: { customers: Customer[]; initialQuery: string }) {
  const { rowsPerPage } = useStore(settingsStore);
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState<CustomerStatus | "all">("all");
  const [sort, setSort] = useState<{ key: SortKey; direction: Direction }>({ key: "name", direction: "ascending" });
  const [page, setPage] = useState(1);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = customers.filter(
      (c) =>
        (status === "all" || c.status === status) &&
        (!q || [c.name, c.email, c.company].some((field) => field.toLowerCase().includes(q))),
    );
    const sign = sort.direction === "ascending" ? 1 : -1;
    return matching.sort((a, b) => sign * compare(a, b, sort.key));
  }, [customers, query, status, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const current = Math.min(page, pages);
  const visible = rows.slice((current - 1) * rowsPerPage, current * rowsPerPage);

  function toggleSort(key: SortKey) {
    setSort((s) => ({ key, direction: s.key === key && s.direction === "ascending" ? "descending" : "ascending" }));
    setPage(1);
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <div className="flex flex-col gap-3 border-b border-zinc-100 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="customer-search" className="sr-only">
            Search by name, email or company
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            id="customer-search"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Search by name, email or company"
            className="h-9 w-full rounded-lg border border-zinc-200 pr-3 pl-9 text-sm placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="customer-status" className="text-sm text-zinc-500">
            Status
          </label>
          <select
            id="customer-status"
            value={status}
            onChange={(event) => {
              const next = CUSTOMER_STATUSES.find((s) => s === event.target.value);
              setStatus(next ?? "all");
              setPage(1);
            }}
            className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm capitalize focus:border-zinc-400 focus:outline-none"
          >
            <option value="all">All</option>
            {CUSTOMER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {visible.length ? (
        <div className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Customers, sorted by {sort.key} ({sort.direction}), page {current} of {pages}
            </caption>
            <thead>
              <tr className="border-b border-zinc-100 text-left text-xs text-zinc-500">
                {COLUMNS.map((column) => {
                  const sorted = sort.key === column.key ? sort.direction : "none";
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      aria-sort={sorted}
                      className={`px-4 py-2.5 font-medium ${column.numeric ? "text-right" : ""} ${column.className ?? ""}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        className={`inline-flex items-center gap-1 rounded hover:text-zinc-900 ${sorted === "none" ? "" : "text-zinc-900"}`}
                      >
                        {column.label}
                        <SortIcon direction={sorted} className="size-3.5" />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visible.map((c) => (
                <tr key={c.id} className="hover:bg-zinc-50/70">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-600"
                      >
                        {initials(c.name)}
                      </span>
                      <div className="min-w-0">
                        <Link href={`/customers/${c.id}`} className="font-medium text-zinc-900 hover:underline">
                          {c.name}
                        </Link>
                        <p className="truncate text-xs text-zinc-500">
                          {c.email}
                          <span className="capitalize sm:hidden"> · {c.status}</span>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-4 py-3 text-zinc-700 md:table-cell">{c.company}</td>
                  <td className="hidden px-4 py-3 text-zinc-700 sm:table-cell">{c.plan}</td>
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{formatCurrency(c.mrr)}</td>
                  <td className="hidden px-4 py-3 text-zinc-500 lg:table-cell">{formatDate(c.joinedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          title="No customers match"
          description={query ? `Nothing found for “${query.trim()}”. Check the spelling or clear the filters.` : "No customers have this status."}
          action={
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setStatus("all");
                setPage(1);
              }}
              className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3.5 text-sm font-medium hover:bg-zinc-50"
            >
              Clear filters
            </button>
          }
        />
      )}

      <Pagination page={current} pages={pages} total={rows.length} pageSize={rowsPerPage} label="customers" onPage={setPage} />
    </div>
  );
}
