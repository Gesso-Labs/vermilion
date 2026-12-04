import Link from "next/link";
import { EmptyState } from "@/components/empty-state";

export default function DealNotFound() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <EmptyState
        title="Deal not found"
        description="This deal doesn't exist or was removed. Find it on the pipeline board."
        action={
          <Link
            href="/"
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            Back to the pipeline
          </Link>
        }
      />
    </div>
  );
}
