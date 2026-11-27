"use client";

import { motion } from "motion/react";
import { type KeyboardEvent, useId, useRef } from "react";
import { CheckIcon } from "../ui/icons";
import { focusRoving, rovingIndex } from "../ui/modal";
import { CUSTOM_FORMAT_ID, CUSTOM_MAX, CUSTOM_MIN, FORMATS, parseDimension } from "./formats";

interface FormatStepProps {
	formatId: string;
	custom: { width: string; height: string };
	onFormat(id: string): void;
	onCustom(custom: { width: string; height: string }): void;
	labelledBy: string;
	columns: number;
}

const CHOICES = [...FORMATS.map((f) => ({ id: f.id, name: f.name, width: f.width, height: f.height, note: f.note })), null];

const listVariants = { hidden: {}, show: { transition: { staggerChildren: 0.015 } } };
const itemVariants = {
	hidden: { opacity: 0, y: 4 },
	show: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.2, 0, 0, 1] as const } },
};

/** Format cards with true-aspect thumbnails, plus custom W × H. */
export function FormatStep({ formatId, custom, onFormat, onCustom, labelledBy, columns }: FormatStepProps) {
	const widthId = useId();
	const heightId = useId();
	const errorId = useId();
	const groupRef = useRef<HTMLDivElement>(null);
	const ids = CHOICES.map((c) => c?.id ?? CUSTOM_FORMAT_ID);
	const selectedIndex = Math.max(0, ids.indexOf(formatId));
	const isCustom = formatId === CUSTOM_FORMAT_ID;
	const width = parseDimension(custom.width);
	const height = parseDimension(custom.height);
	const customW = width ?? 1080;
	const customH = height ?? 1080;

	const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
		const next = rovingIndex(e, index, ids.length, columns);
		if (next === null) return;
		e.preventDefault();
		onFormat(ids[next]);
		focusRoving(groupRef.current, next);
	};

	return (
		<div className="ob-formats">
			<motion.div
				ref={groupRef}
				role="radiogroup"
				aria-labelledby={labelledBy}
				className="ob-format-grid"
				style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
				variants={listVariants}
				initial="hidden"
				animate="show"
			>
				{CHOICES.map((choice, i) => {
					const id = ids[i];
					const w = choice?.width ?? customW;
					const h = choice?.height ?? customH;
					const box = 44;
					const s = box / Math.max(w, h);
					const checked = id === formatId;
					return (
						<motion.button
							key={id}
							type="button"
							role="radio"
							aria-checked={checked}
							tabIndex={i === selectedIndex ? 0 : -1}
							data-roving=""
							data-format={id}
							className="ob-format"
							variants={itemVariants}
							onClick={() => onFormat(id)}
							onKeyDown={(e) => onKeyDown(e, i)}
						>
							{checked && (
								<span className="vm-card-check" aria-hidden="true">
									<CheckIcon size={12} strokeWidth={2.4} />
								</span>
							)}
							<span className="ob-thumb" aria-hidden="true">
								<motion.span
									className={choice ? "ob-thumb-shape" : "ob-thumb-shape is-custom"}
									initial={false}
									animate={{ width: Math.max(8, w * s), height: Math.max(8, h * s) }}
									transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
								/>
							</span>
							<span className="ob-format-name">{choice?.name ?? "Custom"}</span>
							<span className="ob-format-size">{choice ? (choice.note ?? `${w} × ${h}`) : "Any size"}</span>
						</motion.button>
					);
				})}
			</motion.div>
			{isCustom && (
				<motion.fieldset
					className="ob-custom"
					initial={{ opacity: 0, y: -6 }}
					animate={{ opacity: 1, y: 0 }}
					transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
				>
					<legend className="vm-label">Custom size (px)</legend>
					<div className="ob-custom-row">
						<label className="ob-dim" htmlFor={widthId}>
							<span>W</span>
							<input
								id={widthId}
								className="vm-input is-mono"
								inputMode="numeric"
								aria-invalid={width === null}
								aria-describedby={errorId}
								value={custom.width}
								onChange={(e) => onCustom({ ...custom, width: e.target.value })}
							/>
						</label>
						<span className="ob-times" aria-hidden="true">
							×
						</span>
						<label className="ob-dim" htmlFor={heightId}>
							<span>H</span>
							<input
								id={heightId}
								className="vm-input is-mono"
								inputMode="numeric"
								aria-invalid={height === null}
								aria-describedby={errorId}
								value={custom.height}
								onChange={(e) => onCustom({ ...custom, height: e.target.value })}
							/>
						</label>
					</div>
					<p id={errorId} className={width === null || height === null ? "vm-inline-error" : "vm-hint"} role="status">
						{width === null || height === null ? `Use whole pixels between ${CUSTOM_MIN} and ${CUSTOM_MAX}.` : `${width} × ${height} px`}
					</p>
				</motion.fieldset>
			)}
		</div>
	);
}
