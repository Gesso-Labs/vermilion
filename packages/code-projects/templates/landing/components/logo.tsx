import { site } from "@/lib/site";

/** The wordmark: a CSS-drawn mark and the site name. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-zinc-900">
      <span aria-hidden="true" className="grid size-7 place-items-center rounded-lg bg-zinc-900 shadow-sm">
        <span className="size-2.5 rotate-45 rounded-[3px] bg-white" />
      </span>
      {site.name}
    </span>
  );
}
