"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { SearchIcon } from "@/components/icons";
import { CONTACT_TAGS, type Contact, type ContactTag, getMember, getTeam } from "@/lib/data";
import { formatDate, initials } from "@/lib/format";

const TAG_STYLE: Record<ContactTag, string> = {
  "Decision maker": "bg-violet-50 text-violet-700 ring-violet-600/20",
  Champion: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  Influencer: "bg-sky-50 text-sky-700 ring-sky-600/20",
  "Technical buyer": "bg-amber-50 text-amber-800 ring-amber-600/25",
};

export function TagBadge({ tag }: { tag: ContactTag }) {
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TAG_STYLE[tag]}`}>{tag}</span>;
}

const select =
  "h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-sm focus:border-zinc-400 focus:outline-none";

/** Contacts with a search box and filters by role tag and owner. */
export function ContactsList({ contacts, initialQuery }: { contacts: Contact[]; initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const [tag, setTag] = useState<ContactTag | "all">("all");
  const [owner, setOwner] = useState("all");
  const q = query.trim().toLowerCase();
  const rows = contacts.filter(
    (c) =>
      (tag === "all" || c.tag === tag) &&
      (owner === "all" || c.ownerId === owner) &&
      (!q || [c.name, c.email, c.company, c.title].some((field) => field.toLowerCase().includes(q))),
  );
  const filtered = Boolean(q) || tag !== "all" || owner !== "all";

  return (
    <div className="rounded-xl border border-zinc-200 bg-white shadow-xs">
      <div className="flex flex-col gap-3 border-b border-zinc-100 p-4 md:flex-row md:items-center">
        <div className="relative flex-1">
          <label htmlFor="contact-search" className="sr-only">
            Search contacts
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            id="contact-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, company, title or email"
            className="h-9 w-full rounded-lg border border-zinc-200 pr-3 pl-9 text-sm placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <label htmlFor="contact-tag" className="sr-only">
            Role
          </label>
          <select id="contact-tag" value={tag} onChange={(e) => setTag(CONTACT_TAGS.find((t) => t === e.target.value) ?? "all")} className={select}>
            <option value="all">All roles</option>
            {CONTACT_TAGS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <label htmlFor="contact-owner" className="sr-only">
            Owner
          </label>
          <select id="contact-owner" value={owner} onChange={(e) => setOwner(e.target.value)} className={select}>
            <option value="all">All owners</option>
            {getTeam().map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {rows.length ? (
        <>
          <p className="sr-only" aria-live="polite">
            {rows.length} contacts shown
          </p>
          <ul className="divide-y divide-zinc-100">
            {rows.map((c) => (
              <li key={c.id} className="flex items-center gap-4 px-4 py-3 hover:bg-zinc-50/70 sm:px-5">
                <span
                  aria-hidden="true"
                  className="grid size-9 shrink-0 place-items-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-600"
                >
                  {initials(c.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/contacts/${c.id}`} className="text-sm font-medium text-zinc-900 hover:underline">
                    {c.name}
                  </Link>
                  <p className="truncate text-xs text-zinc-500">
                    {c.title} · {c.company}
                  </p>
                </div>
                <div className="hidden md:block">
                  <TagBadge tag={c.tag} />
                </div>
                <p className="hidden w-32 text-sm text-zinc-600 lg:block">{getMember(c.ownerId)?.name ?? "Unassigned"}</p>
                <p className="hidden w-28 text-right text-xs text-zinc-500 sm:block">
                  <span className="sr-only">Last contacted </span>
                  {formatDate(c.lastContactedAt)}
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          title={filtered ? "No contacts match" : "No contacts yet"}
          description={filtered ? "Try another search, or clear the filters." : "Contacts you add will show up here."}
          action={
            filtered ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setTag("all");
                  setOwner("all");
                }}
                className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3.5 text-sm font-medium hover:bg-zinc-50"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
