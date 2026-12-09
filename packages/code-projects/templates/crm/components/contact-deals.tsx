"use client";

import Link from "next/link";
import { type Deal, getStage } from "@/lib/data";
import { formatCurrency, formatDate } from "@/lib/format";
import { useDeals } from "@/lib/store";

/** A contact's deals, with the stages as moved on the board. */
export function ContactDeals({ deals: seed }: { deals: Deal[] }) {
  const deals = useDeals(seed);
  if (!deals.length) return <p className="px-5 py-10 text-center text-sm text-zinc-500">No deals with this contact yet.</p>;
  return (
    <ul className="divide-y divide-zinc-100">
      {deals.map((deal) => (
        <li key={deal.id} className="flex items-center gap-4 px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <Link href={`/deals/${deal.id}`} className="text-sm font-medium hover:underline">
              {deal.title}
            </Link>
            <p className="text-xs text-zinc-500">Expected close {formatDate(deal.closeDate)}</p>
          </div>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">{getStage(deal.stage).label}</span>
          <span className="w-20 text-right text-sm font-semibold tabular-nums">{formatCurrency(deal.value)}</span>
        </li>
      ))}
    </ul>
  );
}
