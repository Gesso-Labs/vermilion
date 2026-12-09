import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DealWorkspace } from "@/components/deal-workspace";
import { ArrowLeftIcon } from "@/components/icons";
import { getActivities, getContact, getDeal, getDeals, getMember } from "@/lib/data";

type Props = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return getDeals().map((d) => ({ id: d.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const deal = getDeal((await params).id);
  return { title: deal ? `${deal.company}: ${deal.title}` : "Deal not found" };
}

export default async function DealPage({ params }: Props) {
  const deal = getDeal((await params).id);
  if (!deal) notFound();
  const contact = getContact(deal.contactId);
  const owner = getMember(deal.ownerId);
  return (
    <>
      <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeftIcon className="size-4" />
        Pipeline
      </Link>
      <div className="mt-4 mb-6">
        <p className="text-sm font-medium text-zinc-500">{deal.company}</p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">{deal.title}</h1>
      </div>
      <DealWorkspace deal={deal} contact={contact ?? null} ownerName={owner?.name ?? "Unassigned"} activities={getActivities(deal.id)} />
    </>
  );
}
