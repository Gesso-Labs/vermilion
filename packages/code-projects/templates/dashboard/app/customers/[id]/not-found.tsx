import Link from "next/link";
import { EmptyState } from "@/components/empty-state";

export default function CustomerNotFound() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <EmptyState
        title="Customer not found"
        description="This customer doesn't exist or was removed. Check the link, or find them in the customer list."
        action={
          <Link
            href="/customers"
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Back to customers
          </Link>
        }
      />
    </div>
  );
}
