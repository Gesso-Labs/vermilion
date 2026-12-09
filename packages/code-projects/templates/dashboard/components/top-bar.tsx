"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { MenuIcon, SearchIcon } from "@/components/icons";
import { UserMenu } from "@/components/user-menu";

/** Search (customers by name, email or company) and the user menu; the menu button opens the sidebar on mobile. */
export function TopBar({ menuOpen, onMenu }: { menuOpen: boolean; onMenu: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = query.trim();
    router.push(q ? `/customers?q=${encodeURIComponent(q)}` : "/customers");
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-zinc-200 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onMenu}
        aria-controls="sidebar"
        aria-expanded={menuOpen}
        className="grid size-9 shrink-0 place-items-center rounded-lg border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 lg:hidden"
      >
        <MenuIcon className="size-4" />
        <span className="sr-only">Open menu</span>
      </button>

      <form role="search" onSubmit={search} className="relative max-w-md flex-1">
        <label htmlFor="global-search" className="sr-only">
          Search customers
        </label>
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
        <input
          id="global-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search customers…"
          className="h-9 w-full rounded-lg border border-zinc-200 bg-zinc-50 pr-3 pl-9 text-sm placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
        />
      </form>

      <div className="ml-auto">
        <UserMenu />
      </div>
    </header>
  );
}
