import type { Metadata } from "next";
import { CustomersTable } from "@/components/customers-table";
import { PageHeader } from "@/components/page-header";
import { getCustomers } from "@/lib/data";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const customers = getCustomers();
  return (
    <>
      <PageHeader title="Customers" description={`${customers.length} accounts across every plan.`} />
      {/* A new search from the top bar starts the table over with that query. */}
      <CustomersTable key={query} customers={customers} initialQuery={query} />
    </>
  );
}
