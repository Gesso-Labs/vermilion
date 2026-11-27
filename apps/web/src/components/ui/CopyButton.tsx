"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "./icons";

/** A command line with a copy button, e.g. install steps. */
export function CommandLine({ command }: { command: string }) {
	return (
		<div className="vm-command">
			<code>{command}</code>
			<CopyButton text={command} />
		</div>
	);
}

export function CopyButton({ text }: { text: string }) {
	const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
	const timer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	const copy = () => {
		window.clearTimeout(timer.current);
		navigator.clipboard
			.writeText(text)
			.then(() => setState("copied"))
			.catch(() => setState("failed"))
			.finally(() => {
				timer.current = window.setTimeout(() => setState("idle"), 1800);
			});
	};

	const label = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy";
	return (
		<button type="button" className="vm-copy" onClick={copy} aria-label={`${label}: ${text}`} data-state={state}>
			<AnimatePresence mode="wait" initial={false}>
				<motion.span
					key={state}
					className="vm-copy-icon"
					initial={{ opacity: 0, scale: 0.6 }}
					animate={{ opacity: 1, scale: 1 }}
					exit={{ opacity: 0, scale: 0.6 }}
					transition={{ duration: 0.12 }}
				>
					{state === "copied" ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
				</motion.span>
			</AnimatePresence>
			<span aria-hidden="true">{label}</span>
			<span className="vm-sr-only" aria-live="polite">
				{state === "copied" ? "Copied to the clipboard" : state === "failed" ? "Couldn't copy; select the text instead" : ""}
			</span>
		</button>
	);
}
