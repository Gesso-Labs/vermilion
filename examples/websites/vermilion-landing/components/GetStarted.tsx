"use client";

import { useState } from "react";

const snippet = `git clone https://github.com/vermilion-studio/vermilion
cd vermilion
bun install
bun run dev`;

export default function GetStarted({ align = "start" }: { align?: "start" | "center" }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`flex w-full flex-col gap-4 ${align === "center" ? "items-center" : "items-start"}`}>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-12 items-center rounded-full bg-white px-6 text-[15px] font-medium text-ink transition-colors hover:bg-zinc-200"
        >
          Get started
        </button>
        <a
          href="https://github.com/vermilion-studio/vermilion"
          className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong px-6 text-[15px] font-medium transition-colors hover:bg-white/5"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="currentColor">
            <path d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9z" />
          </svg>
          Star on GitHub
        </a>
      </div>
      {open && (
        <div className="w-full max-w-[520px] overflow-hidden rounded-xl border border-line-strong bg-panel text-left">
          <div className="flex items-center justify-between border-b border-line px-4 py-2">
            <span className="text-xs text-mute">Terminal</span>
            <button
              type="button"
              onClick={copy}
              className="rounded-md px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-white/10"
            >
              <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
          <pre className="overflow-x-auto px-4 py-4 font-mono text-[13px] leading-6 text-zinc-200">
            {snippet.split("\n").map((line) => (
              <div key={line}>
                <span aria-hidden className="select-none text-vermilion">$ </span>
                {line}
              </div>
            ))}
          </pre>
        </div>
      )}
    </div>
  );
}
