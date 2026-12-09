import Link from "next/link";
import { EmptyState } from "@/components/empty-state";

export default function ContactNotFound() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <EmptyState
        title="Contact not found"
        description="This contact doesn't exist or was removed. Find them in the contact list."
        action={
          <Link
            href="/contacts"
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Back to contacts
          </Link>
        }
      />
    </div>
  );
}
