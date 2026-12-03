import Link from "next/link";
import { Logo } from "@/components/logo";
import { navLinks } from "@/components/site-header";
import { site } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="border-t border-zinc-200">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm leading-6 text-zinc-500">{site.tagline}</p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-8 gap-y-3 text-sm text-zinc-600">
            {navLinks.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="hover:text-zinc-900">
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <a href={`mailto:${site.email}`} className="hover:text-zinc-900">
                Contact
              </a>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-zinc-200">
        <p className="mx-auto max-w-6xl px-6 py-6 text-sm text-zinc-500">
          &copy; {new Date().getFullYear()} {site.name}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
