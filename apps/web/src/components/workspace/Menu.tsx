"use client";

import { AnimatePresence, motion } from "motion/react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { CheckIcon } from "../ui/icons";

export type MenuEntry =
	| { kind: "item"; label: string; onSelect(): void; id?: string; danger?: boolean; checked?: boolean; title?: string }
	| { kind: "separator"; id: string }
	| { kind: "label"; label: string };

interface MenuButtonProps {
	/** Accessible name of the trigger. */
	label: string;
	className: string;
	children: ReactNode;
	entries: MenuEntry[];
	/** Which edge of the trigger the menu lines up with. */
	align?: "start" | "end";
	title?: string;
	testId?: string;
}

const menuItems = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];

/** A button that opens a menu (arrow keys, Home/End, Esc, click outside). Items are closed over by the caller. */
export function MenuButton({ label, className, children, entries, align = "start", title, testId }: MenuButtonProps) {
	const [open, setOpen] = useState(false);
	const menuId = useId();
	const rootRef = useRef<HTMLDivElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const menuRef = useRef<HTMLDivElement>(null);
	const focusFirst = useRef<"first" | "last">("first");

	useEffect(() => {
		if (!open) return;
		const list = menuItems(menuRef.current);
		(focusFirst.current === "last" ? list[list.length - 1] : list[0])?.focus({ preventScroll: true });
		const onPointer = (e: PointerEvent) => {
			if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", onPointer, true);
		return () => document.removeEventListener("pointerdown", onPointer, true);
	}, [open]);

	const close = (refocus: boolean) => {
		setOpen(false);
		if (refocus) triggerRef.current?.focus({ preventScroll: true });
	};

	const onMenuKeyDown = (e: KeyboardEvent) => {
		const list = menuItems(menuRef.current);
		const index = document.activeElement instanceof HTMLButtonElement ? list.indexOf(document.activeElement) : -1;
		let next: number | null = null;
		if (e.key === "ArrowDown") next = (index + 1) % list.length;
		else if (e.key === "ArrowUp") next = (index - 1 + list.length) % list.length;
		else if (e.key === "Home") next = 0;
		else if (e.key === "End") next = list.length - 1;
		else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			close(true);
			return;
		} else if (e.key === "Tab") {
			close(false);
			return;
		}
		if (next === null) return;
		e.preventDefault();
		list[next]?.focus();
	};

	return (
		<div className="ws-menu-root" ref={rootRef}>
			<button
				ref={triggerRef}
				type="button"
				className={className}
				aria-label={label}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				title={title}
				data-testid={testId}
				onClick={() => {
					focusFirst.current = "first";
					setOpen((v) => !v);
				}}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown" || e.key === "ArrowUp") {
						e.preventDefault();
						focusFirst.current = e.key === "ArrowUp" ? "last" : "first";
						setOpen(true);
					}
				}}
			>
				{children}
			</button>
			<AnimatePresence>
				{open && (
					<motion.div
						ref={menuRef}
						id={menuId}
						role="menu"
						aria-label={label}
						className="ws-menu"
						data-align={align}
						initial={{ opacity: 0, y: -4 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, transition: { duration: 0.08 } }}
						transition={{ duration: 0.12, ease: [0.2, 0, 0, 1] }}
						onKeyDown={onMenuKeyDown}
					>
						{entries.map((entry) => {
							if (entry.kind === "separator") return <hr key={entry.id} className="ws-menu-sep" />;
							if (entry.kind === "label") {
								return (
									<div key={`label-${entry.label}`} className="ws-menu-label" aria-hidden="true">
										{entry.label}
									</div>
								);
							}
							const select = () => {
								close(true);
								entry.onSelect();
							};
							return entry.checked === undefined ? (
								<button
									key={entry.id ?? entry.label}
									type="button"
									role="menuitem"
									tabIndex={-1}
									title={entry.title}
									className="ws-menu-item"
									data-danger={entry.danger ? "" : undefined}
									onClick={select}
								>
									<span className="vm-ellipsis">{entry.label}</span>
								</button>
							) : (
								<button
									key={entry.id ?? entry.label}
									type="button"
									role="menuitemradio"
									aria-checked={entry.checked}
									tabIndex={-1}
									title={entry.title}
									className="ws-menu-item"
									onClick={select}
								>
									<span className="ws-menu-check">{entry.checked && <CheckIcon size={14} />}</span>
									<span className="vm-ellipsis">{entry.label}</span>
								</button>
							);
						})}
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}
