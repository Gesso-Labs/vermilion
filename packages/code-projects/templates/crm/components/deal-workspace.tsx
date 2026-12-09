"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useMemo, useState } from "react";
import { Card } from "@/components/card";
import { ChatIcon, MailIcon, NoteIcon, PhoneIcon, UsersIcon } from "@/components/icons";
import { Toast } from "@/components/toast";
import { type Activity, type ActivityType, type Contact, type Deal, getMember, isStageId, STAGES } from "@/lib/data";
import { formatCurrency, formatDate, formatDateTime, initials } from "@/lib/format";
import { addNote, moveDeal, pipelineStore, settingsStore, useDeals, useStore } from "@/lib/store";

const MAX_NOTE = 2000;

const TYPE: Record<ActivityType, { label: string; icon: typeof NoteIcon; tone: string }> = {
  call: { label: "Call", icon: PhoneIcon, tone: "bg-sky-50 text-sky-700" },
  email: { label: "Email", icon: MailIcon, tone: "bg-violet-50 text-violet-700" },
  meeting: { label: "Meeting", icon: UsersIcon, tone: "bg-amber-50 text-amber-700" },
  note: { label: "Note", icon: NoteIcon, tone: "bg-zinc-100 text-zinc-700" },
  stage: { label: "Stage", icon: ChatIcon, tone: "bg-emerald-50 text-emerald-700" },
};

interface TimelineItem {
  id: string;
  type: ActivityType;
  text: string;
  author: string;
  at: string;
}

/** A deal's details (stage you can change), its activity timeline and notes you add; saved in this browser. */
export function DealWorkspace({
  deal: seed,
  contact,
  ownerName,
  activities,
}: {
  deal: Deal;
  contact: Contact | null;
  ownerName: string;
  activities: Activity[];
}) {
  const seedDeals = useMemo(() => [seed], [seed]);
  const deal = useDeals(seedDeals)[0] ?? seed;
  const { notes } = useStore(pipelineStore);
  const settings = useStore(settingsStore);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const stage = STAGES.find((s) => s.id === deal.stage) ?? STAGES[0];

  const timeline: TimelineItem[] = [
    ...notes.filter((n) => n.dealId === deal.id).map((n) => ({ id: n.id, type: "note" as const, text: n.text, author: n.author, at: n.at })),
    ...activities.map((a) => ({ id: a.id, type: a.type, text: a.text, author: getMember(a.authorId)?.name ?? "Someone", at: a.at })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = text.trim();
    if (!note) return setError("Write something first.");
    if (note.length > MAX_NOTE) return setError(`Keep notes under ${MAX_NOTE} characters.`);
    addNote(deal.id, note, settings.name);
    setText("");
    setError(null);
    setToast("Note added");
  }

  const details = [
    { label: "Value", value: formatCurrency(deal.value) },
    { label: "Win probability", value: `${Math.round(stage.probability * 100)}%` },
    { label: "Expected close", value: formatDate(deal.closeDate) },
    { label: "Owner", value: ownerName },
    { label: "Created", value: formatDate(deal.createdAt) },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card title="Add a note">
          <form onSubmit={submit} className="p-5">
            <label htmlFor="note" className="sr-only">
              Note
            </label>
            <textarea
              id="note"
              rows={3}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              placeholder="What happened? Next steps, objections, who you spoke to…"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "note-error" : undefined}
              className="w-full resize-y rounded-lg border border-zinc-200 px-3 py-2 text-sm placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none aria-[invalid=true]:border-red-400"
            />
            <div className="mt-3 flex items-center justify-between gap-4">
              {error ? (
                <p id="note-error" className="text-xs text-red-600">
                  {error}
                </p>
              ) : (
                <p className="text-xs text-zinc-500 tabular-nums">
                  {text.length} / {MAX_NOTE}
                </p>
              )}
              <button
                type="submit"
                disabled={!text.trim()}
                className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
              >
                Add note
              </button>
            </div>
          </form>
        </Card>

        <Card title="Activity">
          {timeline.length ? (
            <ol className="px-5 py-2">
              {timeline.map((item, i) => {
                const kind = TYPE[item.type];
                const Icon = kind.icon;
                return (
                  <li key={item.id} className="relative flex gap-3 py-3">
                    {i < timeline.length - 1 ? (
                      <span aria-hidden="true" className="absolute top-11 bottom-0 left-4 w-px bg-zinc-200" />
                    ) : null}
                    <span className={`relative grid size-8 shrink-0 place-items-center rounded-full ${kind.tone}`}>
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1 pt-1">
                      <p className="text-xs text-zinc-500">
                        <span className="font-medium text-zinc-700">{kind.label}</span> · {item.author || "You"} ·{" "}
                        <time dateTime={item.at}>{formatDateTime(item.at)}</time>
                      </p>
                      <p className="mt-1 text-sm whitespace-pre-line text-zinc-800">{item.text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">No activity yet. Add the first note above.</p>
          )}
        </Card>
      </div>

      <div className="space-y-6">
        <Card title="Details">
          <div className="p-5">
            <label htmlFor="stage" className="mb-1.5 block text-xs text-zinc-500">
              Stage
            </label>
            <select
              id="stage"
              value={deal.stage}
              onChange={(e) => {
                if (!isStageId(e.target.value)) return;
                moveDeal(deal.id, e.target.value);
                setToast(`Moved to ${STAGES.find((s) => s.id === e.target.value)?.label}`);
              }}
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-2.5 text-sm font-medium focus:border-zinc-400 focus:outline-none"
            >
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <ol aria-hidden="true" className="mt-3 flex gap-1">
              {STAGES.map((s) => (
                <li key={s.id} className={`h-1.5 flex-1 rounded-full ${s.probability <= stage.probability ? "bg-zinc-900" : "bg-zinc-200"}`} />
              ))}
            </ol>
            <dl className="mt-5 space-y-3 text-sm">
              {details.map((d) => (
                <div key={d.label} className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{d.label}</dt>
                  <dd className="text-right font-medium tabular-nums">{d.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Card>

        <Card title="Contact">
          {contact ? (
            <div className="p-5">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-600"
                >
                  {initials(contact.name)}
                </span>
                <div className="min-w-0">
                  <Link href={`/contacts/${contact.id}`} className="font-medium hover:underline">
                    {contact.name}
                  </Link>
                  <p className="truncate text-xs text-zinc-500">
                    {contact.title}, {contact.company}
                  </p>
                </div>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li>
                  <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-2 text-zinc-700 hover:text-zinc-900 hover:underline">
                    <MailIcon className="size-4 text-zinc-400" />
                    {contact.email}
                  </a>
                </li>
                <li>
                  <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-2 text-zinc-700 hover:text-zinc-900 hover:underline">
                    <PhoneIcon className="size-4 text-zinc-400" />
                    {contact.phone}
                  </a>
                </li>
              </ul>
            </div>
          ) : (
            <p className="p-5 text-sm text-zinc-500">No contact linked to this deal.</p>
          )}
        </Card>
      </div>
      <Toast message={toast} onDone={hideToast} />
    </div>
  );
}
