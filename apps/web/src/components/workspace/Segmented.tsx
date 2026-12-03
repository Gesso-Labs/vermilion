"use client";

import { useRef } from "react";
import { focusRoving, rovingIndex } from "../ui/modal";

interface SegmentedProps<T extends string> {
	label: string;
	value: T;
	options: readonly { value: NoInfer<T>; label: string }[];
	onChange(value: NoInfer<T>): void;
}

/** A compact segmented control (radio group with arrow keys). */
export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
	const ref = useRef<HTMLDivElement>(null);
	return (
		<div ref={ref} role="radiogroup" aria-label={label} className="ws-segmented">
			{options.map((option, i) => {
				const checked = option.value === value;
				return (
					// biome-ignore lint/a11y/useSemanticElements: a segmented control; buttons with roving focus read and style better than radio inputs.
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={checked}
						tabIndex={checked ? 0 : -1}
						data-roving=""
						className="ws-segment"
						onClick={() => onChange(option.value)}
						onKeyDown={(e) => {
							const next = rovingIndex(e, i, options.length);
							if (next === null) return;
							e.preventDefault();
							onChange(options[next].value);
							focusRoving(ref.current, next);
						}}
					>
						{option.label}
					</button>
				);
			})}
		</div>
	);
}
