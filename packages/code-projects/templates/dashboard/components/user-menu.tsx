"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons";
import { initials } from "@/lib/format";
import { settingsStore, useStore } from "@/lib/store";

/** The signed-in user (from Settings) with shortcuts; closes on Escape, outside clicks and navigation. */
export function UserMenu() {
  const settings = useStore(settingsStore);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full py-1 pr-2 pl-1 text-sm hover:bg-zinc-100"
      >
        <span
          aria-hidden="true"
          className="grid size-7 place-items-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white"
        >
          {initials(settings.name)}
        </span>
        <span className="hidden max-w-36 truncate font-medium sm:block">{settings.name}</span>
        <ChevronDownIcon className="size-4 text-zinc-500" />
        <span className="sr-only">Account menu</span>
      </button>
      {open ? (
        <div
          id={menuId}
          className="absolute top-11 right-0 z-30 w-64 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl shadow-zinc-900/10"
        >
          <div className="border-b border-zinc-100 px-3 pt-2 pb-3">
            <p className="truncate text-sm font-medium">{settings.name}</p>
            <p className="truncate text-xs text-zinc-500">{settings.email}</p>
          </div>
          <ul className="pt-1.5 text-sm">
            <li>
              <Link
                href="/settings"
                onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-2 text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
              >
                Account settings
              </Link>
            </li>
            <li>
              <Link
                href="/orders"
                onClick={() => setOpen(false)}
                className="block rounded-lg px-3 py-2 text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
              >
                Billing &amp; orders
              </Link>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  settingsStore.reset();
                  setOpen(false);
                }}
                className="block w-full rounded-lg px-3 py-2 text-left text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900"
              >
                Reset saved settings
              </button>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}
