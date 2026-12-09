import Link from "next/link";
import type { Activity, ActivityType } from "@/lib/data";
import { getCustomer } from "@/lib/data";
import { formatDateTime, initials } from "@/lib/format";

const DOT: Record<ActivityType, string> = {
  signup: "bg-sky-500",
  upgrade: "bg-violet-500",
  order: "bg-emerald-500",
  payment_failed: "bg-red-500",
  churn: "bg-zinc-400",
};

/** A timeline of customer events; each names its customer with a link to them unless `hideCustomer`. */
export function ActivityFeed({ items, hideCustomer = false }: { items: Activity[]; hideCustomer?: boolean }) {
  if (!items.length) return <p className="px-5 py-10 text-center text-sm text-zinc-500">No activity yet.</p>;
  return (
    <ol className="divide-y divide-zinc-100">
      {items.map((item) => {
        const customer = getCustomer(item.customerId);
        return (
          <li key={item.id} className="flex gap-3 px-5 py-3.5">
            <span className="relative mt-0.5 shrink-0">
              <span
                aria-hidden="true"
                className="grid size-8 place-items-center rounded-full bg-zinc-100 text-[11px] font-semibold text-zinc-600"
              >
                {customer ? initials(customer.name) : "?"}
              </span>
              <span aria-hidden="true" className={`absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-white ${DOT[item.type]}`} />
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-zinc-700">
                {hideCustomer || !customer ? null : (
                  <>
                    <Link href={`/customers/${customer.id}`} className="font-medium text-zinc-900 hover:underline">
                      {customer.name}
                    </Link>{" "}
                  </>
                )}
                {item.text}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500">
                <time dateTime={item.at}>{formatDateTime(item.at)}</time>
                {customer && !hideCustomer ? ` · ${customer.company}` : null}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
