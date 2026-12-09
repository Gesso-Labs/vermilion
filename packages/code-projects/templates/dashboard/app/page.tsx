import type { Metadata } from "next";
import Link from "next/link";
import { ActivityFeed } from "@/components/activity-feed";
import { Card } from "@/components/card";
import { KpiCard } from "@/components/kpi-card";
import { PageHeader } from "@/components/page-header";
import { RevenueChart } from "@/components/revenue-chart";
import { StatusBadge } from "@/components/status-badge";
import { getActivity, getCustomer, getKpis, getOrders, getRevenue } from "@/lib/data";
import { formatCurrency, formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  const latestOrders = getOrders().slice(0, 5);
  return (
    <>
      <PageHeader
        title="Overview"
        description="How the business is doing this month."
        actions={
          <Link
            href="/orders"
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            View orders
          </Link>
        }
      />

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {getKpis().map((kpi) => (
          <KpiCard key={kpi.label} kpi={kpi} />
        ))}
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Revenue" className="flex flex-col xl:col-span-2">
          <RevenueChart data={getRevenue()} />
        </Card>
        <Card
          title="Recent activity"
          action={
            <Link href="/customers" className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
              All customers
            </Link>
          }
        >
          <ActivityFeed items={getActivity(6)} />
        </Card>
      </div>

      <Card
        title="Latest orders"
        className="mt-6"
        action={
          <Link href="/orders" className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
            View all
          </Link>
        }
      >
        <ul className="divide-y divide-zinc-100">
          {latestOrders.map((order) => {
            const customer = getCustomer(order.customerId);
            return (
              <li key={order.id} className="flex items-center gap-4 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  {customer ? (
                    <Link href={`/customers/${customer.id}`} className="font-medium hover:underline">
                      {customer.company}
                    </Link>
                  ) : (
                    <span className="font-medium">Unknown customer</span>
                  )}
                  <p className="truncate text-xs text-zinc-500">
                    <span className="font-mono">{order.id}</span> · {formatDate(order.date)}
                  </p>
                </div>
                <span className="hidden min-w-0 truncate text-zinc-500 md:block">{order.description}</span>
                <StatusBadge status={order.status} />
                <span className="w-20 text-right font-medium tabular-nums sm:w-24">{formatCurrency(order.amount, true)}</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
