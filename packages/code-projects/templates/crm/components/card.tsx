import type { ReactNode } from "react";

/** The white panel every section sits on. */
export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-zinc-200 bg-white shadow-xs ${className}`}>
      {title ? (
        <div className="flex items-center justify-between gap-4 border-b border-zinc-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}
