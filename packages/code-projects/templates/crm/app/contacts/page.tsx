import type { Metadata } from "next";
import { ContactsList } from "@/components/contacts-list";
import { PageHeader } from "@/components/page-header";
import { getContacts } from "@/lib/data";

export const metadata: Metadata = { title: "Contacts" };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  const contacts = getContacts();
  return (
    <>
      <PageHeader title="Contacts" description={`${contacts.length} people across your accounts.`} />
      {/* A new search from the top bar starts the list over with that query. */}
      <ContactsList key={query} contacts={contacts} initialQuery={query} />
    </>
  );
}
