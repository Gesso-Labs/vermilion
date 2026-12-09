"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentType, SVGProps } from "react";
import { CloseIcon, OverviewIcon, ReceiptIcon, SettingsIcon, UsersIcon } from "@/components/icons";
import { app } from "@/lib/app";
import { initials } from "@/lib/format";
import { settingsStore, useStore } from "@/lib/store";

interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export const navItems: NavItem[] = [
  { href: "/", label: "Overview", icon: OverviewIcon },
  { href: "/customers", label: "Customers", icon: UsersIcon },
  { href: "/orders", label: "Orders", icon: ReceiptIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const settings = useStore(settingsStore);

  return (
    <aside
      id="sidebar"
      aria-label="Sidebar"
      className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-200 bg-white transition-transform duration-200 ease-out lg:translate-x-0 ${
        open ? "translate-x-0 shadow-2xl shadow-zinc-900/10" : "max-lg:invisible max-lg:-translate-x-full"
      }`}
    >
      <div className="flex h-16 items-center justify-between gap-2 border-b border-zinc-200 px-5">
        <Link href="/" className="flex min-w-0 items-center gap-2.5 rounded-md">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-zinc-900 text-xs font-semibold text-white"
          >
            {initials(app.name) || "A"}
          </span>
          <span className="truncate text-sm font-semibold tracking-tight">{app.name}</span>
        </Link>
        <button
          type="button"
          onClick={onClose}
          className="grid size-8 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 lg:hidden"
        >
          <CloseIcon className="size-4" />
          <span className="sr-only">Close menu</span>
        </button>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 text-[11px] font-medium tracking-wider text-zinc-400 uppercase">Workspace</p>
        <ul className="space-y-0.5">
          {navItems.map(({ href, label, icon: NavIcon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    active ? "bg-zinc-100 text-zinc-900" : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  <NavIcon className={`size-4 ${active ? "text-zinc-900" : "text-zinc-400"}`} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-zinc-200 p-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700"
          >
            {initials(settings.name)}
          </span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{settings.name}</p>
            <p className="truncate text-xs text-zinc-500">{settings.role}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
