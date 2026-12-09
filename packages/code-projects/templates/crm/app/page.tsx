import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { PipelineBoard } from "@/components/pipeline-board";
import { getDeals } from "@/lib/data";

export const metadata: Metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <>
      <PageHeader
        title="Pipeline"
        description="Every open deal by stage. Drag a card to move it."
        actions={
          <Link
            href="/contacts"
            className="inline-flex h-9 items-center rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium hover:bg-zinc-50"
          >
            View contacts
          </Link>
        }
      />
      <PipelineBoard deals={getDeals()} />
    </>
  );
}
