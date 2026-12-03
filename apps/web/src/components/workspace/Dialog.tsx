"use client";

import { motion, useIsPresent } from "motion/react";
import { type ReactNode, useId, useRef } from "react";
import { CloseIcon } from "../ui/icons";
import { focusOnMount, useModal } from "../ui/modal";
import "../agent/agent.css";
import "./workspace.css";

interface DialogProps {
	title: string;
	/** Line under the title. */
	subtitle?: ReactNode;
	onClose(): void;
	children: ReactNode;
	footer: ReactNode;
	/** "sm" for prompts and confirmations, "lg" for the format picker. */
	size?: "sm" | "md" | "lg";
	testId?: string;
	/** Focus this element instead of the title when the dialog opens (e.g. the name field). */
	autoFocus?: "title" | "none";
	/** Wraps the body and footer in a form, so Enter submits. */
	onSubmit?(): void;
}

/** A modal dialog in the design system's style (render inside <AnimatePresence>). Esc and the scrim close it. */
export function Dialog({ title, subtitle, onClose, children, footer, size = "md", testId, autoFocus = "title", onSubmit }: DialogProps) {
	const ref = useRef<HTMLDivElement>(null);
	const present = useIsPresent();
	useModal(ref, present);
	const titleId = useId();

	const content = (
		<>
			<div className="vm-dialog-body">{children}</div>
			<footer className="vm-dialog-foot ws-dialog-foot">{footer}</footer>
		</>
	);

	return (
		<motion.div
			className="vm-dialog-layer"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			exit={{ opacity: 0 }}
			transition={{ duration: 0.16 }}
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					e.stopPropagation();
					onClose();
				}
			}}
		>
			<button type="button" className="vm-dialog-scrim" aria-label={`Close ${title}`} tabIndex={-1} onClick={onClose} />
			<motion.div
				ref={ref}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="vm-dialog ws-dialog"
				data-size={size}
				data-testid={testId}
				initial={{ opacity: 0, y: 8 }}
				animate={{ opacity: 1, y: 0 }}
				exit={{ opacity: 0, y: 4 }}
				transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
			>
				<header className="vm-dialog-head">
					<div className="ws-dialog-heading">
						<h2 id={titleId} className="vm-dialog-title" tabIndex={-1} ref={autoFocus === "title" ? focusOnMount : undefined}>
							{title}
						</h2>
						{subtitle && <p className="vm-dialog-sub">{subtitle}</p>}
					</div>
					<button type="button" className="vm-icon-btn" onClick={onClose} aria-label="Close">
						<CloseIcon size={16} />
					</button>
				</header>
				{onSubmit ? (
					<form
						className="ws-dialog-form"
						onSubmit={(e) => {
							e.preventDefault();
							onSubmit();
						}}
					>
						{content}
					</form>
				) : (
					content
				)}
			</motion.div>
		</motion.div>
	);
}
