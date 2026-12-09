import type { ReactNode } from "react";
import { InboxIcon } from "@/components/icons";

/** What a list shows when it has nothing to show, with a way forward. */
export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-zinc-100 text-zinc-500">
        <InboxIcon className="size-5" />
      </span>
      <h2 className="mt-4 text-sm font-semibold text-zinc-900">{title}</h2>
      <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
