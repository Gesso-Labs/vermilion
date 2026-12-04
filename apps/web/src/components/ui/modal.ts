"use client";

import { type KeyboardEvent, type RefObject, useEffect, useState } from "react";

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Visible, focusable descendants in tab order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && !el.closest("[inert]"));
}

let openModals = 0;

/**
 * Makes `ref` a modal layer while `active`: the studio behind it becomes inert, Tab cycles inside it,
 * and focus returns to whatever had it before once the layer deactivates (pass `useIsPresent()` so focus
 * comes back as soon as the exit animation starts).
 */
export function useModal(ref: RefObject<HTMLElement | null>, active: boolean) {
	// Captured while rendering, before mount-time autofocus (step headings, dialog titles) moves focus.
	const [returnTo] = useState(() =>
		typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
	);
	useEffect(() => {
		const root = ref.current;
		if (!active || !root) return;
		const shell = document.querySelector(".studio, .site-editor, .ws-shell");
		openModals++;
		shell?.setAttribute("inert", "");

		const onKeyDown = (e: globalThis.KeyboardEvent) => {
			if (e.key !== "Tab") return;
			const items = focusableIn(root);
			const first = items[0];
			const last = items[items.length - 1];
			if (!first || !last) {
				e.preventDefault();
				return;
			}
			const current = document.activeElement;
			const inside = current instanceof Node && root.contains(current);
			if (e.shiftKey && (current === first || !inside)) {
				e.preventDefault();
				last.focus();
			} else if (!e.shiftKey && (current === last || !inside)) {
				e.preventDefault();
				first.focus();
			}
		};
		document.addEventListener("keydown", onKeyDown, true);

		return () => {
			document.removeEventListener("keydown", onKeyDown, true);
			openModals--;
			if (openModals === 0) shell?.removeAttribute("inert");
			if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
		};
	}, [ref, active, returnTo]);
}

/**
 * Arrow-key navigation for a group of radio-like buttons (roving tabindex). Returns the index to move to,
 * or null when the key isn't a navigation key. `columns` > 1 makes up/down move by rows.
 */
export function rovingIndex(e: KeyboardEvent, index: number, count: number, columns = 1): number | null {
	if (count === 0) return null;
	const vertical = Math.max(columns, 1);
	switch (e.key) {
		case "ArrowRight":
			return (index + 1) % count;
		case "ArrowLeft":
			return (index - 1 + count) % count;
		case "ArrowDown":
			return columns > 1 ? Math.min(index + vertical, count - 1) : (index + 1) % count;
		case "ArrowUp":
			return columns > 1 ? Math.max(index - vertical, 0) : (index - 1 + count) % count;
		case "Home":
			return 0;
		case "End":
			return count - 1;
		default:
			return null;
	}
}

/** Focuses the n-th `[data-roving]` element inside the event's group container. */
export function focusRoving(group: HTMLElement | null, index: number) {
	group?.querySelectorAll<HTMLElement>("[data-roving]")[index]?.focus();
}

/** Callback ref: focuses the element as soon as it mounts (step headings, dialog titles). */
export function focusOnMount(el: HTMLElement | null) {
	el?.focus({ preventScroll: true });
}
