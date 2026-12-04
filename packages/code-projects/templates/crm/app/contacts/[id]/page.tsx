import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/card";
import { ContactDeals } from "@/components/contact-deals";
import { TagBadge } from "@/components/contacts-list";
import { ArrowLeftIcon, MailIcon, PhoneIcon } from "@/components/icons";
import { getActivities, getContact, getContacts, getDealsOf, getMember } from "@/lib/data";
import { formatDate, formatDateTime, initials } from "@/lib/format";

type Props = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return getContacts().map((c) => ({ id: c.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const contact = getContact((await params).id);
  return { title: contact ? contact.name : "Contact not found" };
}

export default async function ContactPage({ params }: Props) {
  const contact = getContact((await params).id);
  if (!contact) notFound();
  const deals = getDealsOf(contact.id);
  const recent = deals
    .flatMap((d) => getActivities(d.id).map((a) => ({ ...a, deal: d })))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);
  const details = [
    { label: "Company", value: contact.company },
    { label: "Title", value: contact.title },
    { label: "Owner", value: getMember(contact.ownerId)?.name ?? "Unassigned" },
    { label: "Last contacted", value: formatDate(contact.lastContactedAt) },
  ];

  return (
    <>
      <Link href="/contacts" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeftIcon className="size-4" />
        Contacts
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-14 shrink-0 place-items-center rounded-2xl bg-zinc-900 text-lg font-semibold text-white"
          >
            {initials(contact.name)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{contact.name}</h1>
              <TagBadge tag={contact.tag} />
            </div>
            <p className="mt-0.5 text-sm text-zinc-500">
              {contact.title}, {contact.company}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <a
            href={`mailto:${contact.email}`}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
          >
            <MailIcon className="size-4" />
            Email
          </a>
          <a
            href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 text-sm font-medium hover:bg-zinc-50"
          >
            <PhoneIcon className="size-4" />
            Call
          </a>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={`Deals (${deals.length})`}>
            <ContactDeals deals={deals} />
          </Card>
          <Card title="Recent activity">
            {recent.length ? (
              <ul className="divide-y divide-zinc-100">
                {recent.map((a) => (
                  <li key={a.id} className="px-5 py-3.5 text-sm">
                    <p className="text-zinc-800">{a.text}</p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      <Link href={`/deals/${a.deal.id}`} className="font-medium text-zinc-700 hover:underline">
                        {a.deal.title}
                      </Link>{" "}
                      · <time dateTime={a.at}>{formatDateTime(a.at)}</time>
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-10 text-center text-sm text-zinc-500">Nothing logged with {contact.name} yet.</p>
            )}
          </Card>
        </div>
        <Card title="About">
          <dl className="space-y-4 p-5 text-sm">
            {details.map((d) => (
              <div key={d.label}>
                <dt className="text-xs text-zinc-500">{d.label}</dt>
                <dd className="mt-0.5 font-medium">{d.value}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-zinc-500">Email</dt>
              <dd className="mt-0.5 font-medium break-all">{contact.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Phone</dt>
              <dd className="mt-0.5 font-medium">{contact.phone}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </>
  );
}
