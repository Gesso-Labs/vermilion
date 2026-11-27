"use client";

import type { BrandKit } from "@design-studio/editor-engine";
import { useId } from "react";
import type { Format } from "./formats";

/** The prompt we suggest from the chosen format and brand. */
export function suggestPrompt(format: Format, brand: BrandKit | null): string {
	const who = brand?.name.trim() ? brand.name.trim() : "a new brand";
	const parts = [`Design ${format.noun} (${format.width}×${format.height}) for ${who}: ${format.idea}.`];
	if (brand) {
		parts.push(`Use the brand palette ${brand.colors.join(", ")}.`);
		if (brand.headingFont || brand.bodyFont) {
			parts.push(
				[brand.headingFont && `Set headings in ${brand.headingFont}`, brand.bodyFont && `body text in ${brand.bodyFont}`]
					.filter(Boolean)
					.join(" and ")
					.concat("."),
			);
		}
		if (brand.logo) parts.push("Place the attached logo.");
	}
	return parts.join(" ");
}

interface PromptStepProps {
	format: Format;
	value: string;
	onChange(text: string): void;
	onChip(text: string): void;
	agentReady: boolean;
	agentName: string | null;
	error: string | null;
}

/** The first prompt: a big prefilled box and a few ideas for the chosen format. */
export function PromptStep({ format, value, onChange, onChip, agentReady, agentName, error }: PromptStepProps) {
	const boxId = useId();
	const hintId = useId();
	const chipsId = useId();
	return (
		<div className="ob-prompt">
			<label className="vm-label" htmlFor={boxId}>
				Describe your design
			</label>
			<div className="ob-prompt-box">
				<textarea
					id={boxId}
					className="ob-prompt-input"
					rows={6}
					value={value}
					aria-describedby={hintId}
					spellCheck
					onChange={(e) => onChange(e.target.value)}
				/>
				<span className="ob-prompt-hint" id={hintId}>
					<kbd className="vm-kbd">Ctrl</kbd>
					<kbd className="vm-kbd">Enter</kbd> to create
				</span>
			</div>
			<span className="vm-hint ob-chips-label" id={chipsId}>
				Ideas for {format.name.toLowerCase()}
			</span>
			<fieldset className="ob-chips" aria-labelledby={chipsId}>
				{format.suggestions.map((s) => (
					<button key={s} type="button" className="ob-chip" onClick={() => onChip(s)}>
						{s}
					</button>
				))}
			</fieldset>
			{!agentReady && (
				<p className="vm-inline-warn">
					No agent is running, so we'll set up the canvas and your brand now. Send this prompt from the agent panel once an agent is
					connected.
				</p>
			)}
			{agentReady && agentName && <p className="vm-hint ob-prompt-note">{agentName} starts designing as soon as you create.</p>}
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</div>
	);
}
