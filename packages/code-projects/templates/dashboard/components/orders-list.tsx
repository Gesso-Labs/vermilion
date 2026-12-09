import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import type { Order } from "@/lib/data";
import { getCustomer } from "@/lib/data";
import { formatCurrency, formatDate } from "@/lib/format";

/** A table of orders; the customer column links to each customer unless `showCustomer` is false. */
export function OrdersList({ orders, showCustomer = true }: { orders: Order[]; showCustomer?: boolean }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-100 text-left text-xs text-zinc-500">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Order
            </th>
            {showCustomer ? (
              <th scope="col" className="px-4 py-2.5 font-medium">
                Customer
              </th>
            ) : null}
            <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
              Description
            </th>
            <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">
              Date
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Status
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">
              Amount
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {orders.map((order) => {
            const customer = getCustomer(order.customerId);
            return (
              <tr key={order.id} className="hover:bg-zinc-50/70">
                <td className="px-4 py-3 font-mono text-xs text-zinc-600">{order.id}</td>
                {showCustomer ? (
                  <td className="px-4 py-3">
                    {customer ? (
                      <Link href={`/customers/${customer.id}`} className="font-medium text-zinc-900 hover:underline">
                        {customer.company}
                      </Link>
                    ) : (
                      <span className="text-zinc-500">Unknown customer</span>
                    )}
                  </td>
                ) : null}
                <td className="hidden px-4 py-3 text-zinc-700 md:table-cell">
                  {order.description} · {order.items} {order.items === 1 ? "item" : "items"}
                </td>
                <td className="hidden px-4 py-3 text-zinc-500 sm:table-cell">{formatDate(order.date)}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={order.status} />
                </td>
                <td className="px-4 py-3 text-right font-medium tabular-nums">{formatCurrency(order.amount, true)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
