"use client";

import Link from "next/link";
import { AlertIcon } from "@/components/icons";

/** Shown when a screen fails to render: what happened and two ways out. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-zinc-200 bg-white px-6 py-14 text-center shadow-xs">
      <span className="grid size-11 place-items-center rounded-full bg-red-50 text-red-600">
        <AlertIcon className="size-5" />
      </span>
      <h1 className="mt-4 text-base font-semibold">Something went wrong</h1>
      <p className="mt-1 max-w-md text-sm text-zinc-500">{error.message || "This screen couldn't be shown."}</p>
      <div className="mt-6 flex gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3.5 text-sm font-medium text-white hover:bg-zinc-700"
        >
          Try again
        </button>
        <Link href="/" className="inline-flex h-9 items-center rounded-lg border border-zinc-200 px-3.5 text-sm font-medium hover:bg-zinc-50">
          Go to the pipeline
        </Link>
      </div>
    </div>
  );
}
