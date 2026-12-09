"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";

/** "Showing 1–8 of 24" with previous/next buttons. */
export function Pagination({
  page,
  pages,
  total,
  pageSize,
  label,
  onPage,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  label: string;
  onPage: (page: number) => void;
}) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const button =
    "inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:pointer-events-none disabled:opacity-40";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t border-zinc-100 px-4 py-3">
      <p className="text-sm text-zinc-500" aria-live="polite">
        Showing <span className="font-medium text-zinc-900 tabular-nums">{from}</span>–
        <span className="font-medium text-zinc-900 tabular-nums">{to}</span> of{" "}
        <span className="font-medium text-zinc-900 tabular-nums">{total}</span> {label}
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeftIcon className="size-4" />
          <span className="max-sm:sr-only">Previous</span>
        </button>
        <span className="text-sm text-zinc-500 tabular-nums max-sm:hidden">
          {page} / {pages}
        </span>
        <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          <span className="max-sm:sr-only">Next</span>
          <ChevronRightIcon className="size-4" />
        </button>
      </div>
    </nav>
  );
}
