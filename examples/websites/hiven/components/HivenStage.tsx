"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { startHiven } from "@/lib/hiven-engine";

/** Wraps the static scene markup and runs the stepped-scene engine on it. */
export function HivenStage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    return startHiven(ref.current);
  }, []);

  return <div ref={ref}>{children}</div>;
}
