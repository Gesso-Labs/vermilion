"use client";

import Link from "next/link";
import { type DragEvent, type KeyboardEvent, useEffect, useState } from "react";
import { CalendarIcon, GripIcon } from "@/components/icons";
import { type Deal, getMember, STAGES, type StageId } from "@/lib/data";
import { formatCurrency, formatDate, initials } from "@/lib/format";
import { moveDeal, settingsStore, useDeals, useStore } from "@/lib/store";

const DRAG_TYPE = "application/x-deal-id";

/**
 * The deals board: one column per stage. Move a deal by dragging its card (native HTML5 drag and drop) or, from the
 * keyboard, by focusing its handle and pressing ← or →. Moves are saved in this browser.
 */
export function PipelineBoard({ deals: seed }: { deals: Deal[] }) {
  const deals = useDeals(seed);
  const settings = useStore(settingsStore);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<StageId | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [focusDeal, setFocusDeal] = useState<string | null>(null);
  const stages = settings.showWon ? STAGES : STAGES.filter((s) => s.id !== "won");

  // A card moved from the keyboard lands in another column: keep the focus on its handle.
  useEffect(() => {
    if (!focusDeal) return;
    document.getElementById(`grip-${focusDeal}`)?.focus();
    setFocusDeal(null);
  }, [focusDeal]);

  function move(deal: Deal, stage: StageId) {
    if (deal.stage === stage) return;
    moveDeal(deal.id, stage);
    const label = STAGES.find((s) => s.id === stage)?.label ?? stage;
    setAnnouncement(`${deal.company}, ${deal.title}: moved to ${label}.`);
  }

  function onDrop(event: DragEvent<HTMLElement>, stage: StageId) {
    event.preventDefault();
    const id = event.dataTransfer.getData(DRAG_TYPE);
    const deal = deals.find((d) => d.id === id);
    if (deal) move(deal, stage);
    setDragging(null);
    setOver(null);
  }

  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>, deal: Deal) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = stages.findIndex((s) => s.id === deal.stage);
    const next = stages[index + (event.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    move(deal, next.id);
    setFocusDeal(deal.id);
  }

  const open = deals.filter((d) => d.stage !== "won");
  const pipelineValue = open.reduce((sum, d) => sum + d.value, 0);
  const forecast = open.reduce((sum, d) => sum + d.value * (STAGES.find((s) => s.id === d.stage)?.probability ?? 0), 0);
  const won = deals.filter((d) => d.stage === "won").reduce((sum, d) => sum + d.value, 0);

  return (
    <>
      <dl className="mb-6 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200">
        {[
          { label: "Open pipeline", value: formatCurrency(pipelineValue) },
          { label: "Weighted forecast", value: formatCurrency(forecast) },
          { label: "Won", value: formatCurrency(won) },
        ].map((s) => (
          <div key={s.label} className="bg-white px-4 py-3 sm:px-5 sm:py-4">
            <dt className="text-xs text-zinc-500">{s.label}</dt>
            <dd className="mt-1 text-base font-semibold tracking-tight tabular-nums sm:text-lg">{s.value}</dd>
          </div>
        ))}
      </dl>

      <p id="board-help" className="sr-only">
        To move a deal, focus its handle and press the left or right arrow key, or drag the card to another column.
      </p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="relative -mx-4 grid snap-x scroll-px-4 sm:scroll-px-6 lg:scroll-px-0 auto-cols-[minmax(15.5rem,1fr)] min-[1360px]:auto-cols-[minmax(0,1fr)] grid-flow-col gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
        {stages.map((stage) => {
          const cards = deals.filter((d) => d.stage === stage.id);
          const total = cards.reduce((sum, d) => sum + d.value, 0);
          const isOver = over === stage.id && dragging !== null;
          return (
            <section
              key={stage.id}
              aria-labelledby={`stage-${stage.id}`}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setOver(stage.id);
              }}
              onDragLeave={(event) => {
                if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(null);
              }}
              onDrop={(event) => onDrop(event, stage.id)}
              className={`flex min-h-96 snap-start flex-col rounded-xl border p-2 transition-colors ${
                isOver ? "border-zinc-400 bg-zinc-100" : "border-zinc-200 bg-zinc-100/60"
              }`}
            >
              <header className="flex items-center justify-between gap-2 px-2 pt-1 pb-3">
                <h2 id={`stage-${stage.id}`} className="flex items-center gap-2 text-sm font-semibold">
                  {stage.label}
                  <span className="rounded-full bg-white px-1.5 text-xs font-medium text-zinc-500 tabular-nums ring-1 ring-zinc-200">
                    {cards.length}
                  </span>
                </h2>
                <span className="text-xs text-zinc-500 tabular-nums">{formatCurrency(total)}</span>
              </header>
              {cards.length ? (
                <ol className="flex flex-col gap-2">
                  {cards.map((deal) => {
                    const owner = getMember(deal.ownerId);
                    return (
                      <li
                        key={deal.id}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData(DRAG_TYPE, deal.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(deal.id);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                        className={`group rounded-lg border border-zinc-200 bg-white shadow-xs transition hover:border-zinc-300 hover:shadow-sm ${
                          dragging === deal.id ? "opacity-50" : ""
                        } ${settings.compactCards ? "p-2.5" : "p-3.5"}`}
                      >
                        <div className="flex items-start gap-2">
                          <button
                            id={`grip-${deal.id}`}
                            type="button"
                            aria-label={`Move ${deal.title}, now in ${stage.label}`}
                            aria-describedby="board-help"
                            onKeyDown={(event) => onHandleKey(event, deal)}
                            className="-ml-1 grid h-6 w-5 shrink-0 cursor-grab place-items-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 active:cursor-grabbing"
                          >
                            <GripIcon className="size-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/deals/${deal.id}`}
                              className="line-clamp-2 text-sm font-medium text-zinc-900 hover:underline"
                              draggable={false}
                            >
                              {deal.title}
                            </Link>
                            <p className="mt-0.5 truncate text-xs text-zinc-500">{deal.company}</p>
                          </div>
                        </div>
                        {settings.compactCards ? (
                          <p className="mt-1.5 pl-6 text-xs font-semibold tabular-nums">{formatCurrency(deal.value)}</p>
                        ) : (
                          <div className="mt-3 flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold tabular-nums">{formatCurrency(deal.value)}</span>
                            <span className="flex items-center gap-2 text-xs text-zinc-500">
                              <span className="inline-flex items-center gap-1">
                                <CalendarIcon className="size-3.5" />
                                {formatDate(deal.closeDate).replace(/, \d{4}$/, "")}
                              </span>
                              <span
                                title={owner?.name}
                                className="grid size-6 place-items-center rounded-full bg-zinc-100 text-[10px] font-semibold text-zinc-600"
                              >
                                {owner ? initials(owner.name) : "?"}
                                <span className="sr-only">Owner: {owner?.name ?? "unassigned"}</span>
                              </span>
                            </span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className="mx-1 grid flex-1 place-items-center rounded-lg border border-dashed border-zinc-300 px-4 py-10 text-center text-xs text-zinc-500">
                  No deals here. Drag one in.
                </p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
