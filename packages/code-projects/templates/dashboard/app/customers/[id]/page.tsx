import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityFeed } from "@/components/activity-feed";
import { Card } from "@/components/card";
import { EmptyState } from "@/components/empty-state";
import { ArrowLeftIcon, GlobeIcon, MailIcon } from "@/components/icons";
import { OrdersList } from "@/components/orders-list";
import { StatusBadge } from "@/components/status-badge";
import { Tabs } from "@/components/tabs";
import { getActivityOf, getCustomer, getCustomers, getOrdersOf } from "@/lib/data";
import { formatCurrency, formatDate, initials } from "@/lib/format";

type Props = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return getCustomers().map((c) => ({ id: c.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const customer = getCustomer((await params).id);
  return { title: customer ? customer.name : "Customer not found" };
}

export default async function CustomerPage({ params }: Props) {
  const customer = getCustomer((await params).id);
  if (!customer) notFound();
  const orders = getOrdersOf(customer.id);
  const activity = getActivityOf(customer.id);
  const lifetime = orders.filter((o) => o.status === "paid").reduce((sum, o) => sum + o.amount, 0);

  const stats = [
    { label: "Monthly recurring revenue", value: formatCurrency(customer.mrr) },
    { label: "Lifetime value", value: formatCurrency(lifetime) },
    { label: "Orders", value: String(orders.length) },
    { label: "Customer since", value: formatDate(customer.joinedAt) },
  ];

  const details = [
    { label: "Contact", value: customer.name },
    { label: "Email", value: customer.email },
    { label: "Company", value: customer.company },
    { label: "Plan", value: customer.plan },
    { label: "Country", value: customer.country },
    { label: "Customer ID", value: customer.id },
  ];

  return (
    <>
      <Link href="/customers" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeftIcon className="size-4" />
        Customers
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-14 shrink-0 place-items-center rounded-2xl bg-zinc-900 text-lg font-semibold text-white"
          >
            {initials(customer.name)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{customer.name}</h1>
              <StatusBadge status={customer.status} />
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-500">
              <span>{customer.company}</span>
              <span className="inline-flex items-center gap-1">
                <GlobeIcon className="size-3.5" />
                {customer.country}
              </span>
            </p>
          </div>
        </div>
        <a
          href={`mailto:${customer.email}`}
          className="inline-flex h-9 items-center gap-2 self-start rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium hover:bg-zinc-50 sm:self-auto"
        >
          <MailIcon className="size-4" />
          Email {customer.name.split(" ")[0]}
        </a>
      </div>

      <dl className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-white px-5 py-4">
            <dt className="text-xs text-zinc-500">{stat.label}</dt>
            <dd className="mt-1 text-lg font-semibold tracking-tight tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>

      <Tabs
        label="Customer details"
        tabs={[
          {
            id: "overview",
            label: "Overview",
            content: (
              <Card title="Account">
                <dl className="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-2">
                  {details.map((d) => (
                    <div key={d.label}>
                      <dt className="text-xs text-zinc-500">{d.label}</dt>
                      <dd className="mt-0.5 text-sm font-medium break-words">{d.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ),
          },
          {
            id: "orders",
            label: "Orders",
            count: orders.length,
            content: (
              <Card
                title="Orders"
                action={
                  <Link href="/orders" className="text-xs font-medium text-zinc-500 hover:text-zinc-900">
                    All orders
                  </Link>
                }
              >
                {orders.length ? (
                  <OrdersList orders={orders} showCustomer={false} />
                ) : (
                  <EmptyState title="No orders yet" description={`${customer.name} hasn't placed an order yet.`} />
                )}
              </Card>
            ),
          },
          {
            id: "activity",
            label: "Activity",
            count: activity.length,
            content: (
              <Card title="Activity">
                <ActivityFeed items={activity} hideCustomer />
              </Card>
            ),
          },
        ]}
      />
    </>
  );
}
