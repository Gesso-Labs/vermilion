"use client";

import type { BrandKit } from "@design-studio/editor-engine";
import { AnimatePresence, motion } from "motion/react";
import { type DragEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { CheckIcon, ChevronDownIcon, CloseIcon } from "../ui/icons";
import { MAX_COLORS, MIN_COLORS, normalizeHex, PALETTES, readableOn, SWATCH_ROLES } from "./formats";

interface BrandStepProps {
	brand: BrandKit;
	fonts: readonly string[];
	onChange(brand: BrandKit): void;
}

const LOGO_TYPES = ["image/png", "image/svg+xml", "image/jpeg"];
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** Brand name, palette (swatches + presets), heading/body fonts and logo. */
export function BrandStep({ brand, fonts, onChange }: BrandStepProps) {
	const nameId = useId();
	const paletteId = useId();
	const presetsId = useId();
	const logoId = useId();
	const set = (patch: Partial<BrandKit>) => onChange({ ...brand, ...patch });

	const setColor = (index: number, color: string) => set({ colors: brand.colors.map((c, i) => (i === index ? color : c)) });

	return (
		<div className="ob-brand">
			<div className="ob-field">
				<label className="vm-label" htmlFor={nameId}>
					Brand name
				</label>
				<input
					id={nameId}
					className="vm-input is-large"
					placeholder="e.g. Northwind Coffee"
					maxLength={60}
					autoComplete="organization"
					value={brand.name}
					onChange={(e) => set({ name: e.target.value })}
				/>
			</div>

			<div className="ob-field">
				<span className="vm-label" id={paletteId}>
					Palette
				</span>
				<ul className="ob-swatches" aria-labelledby={paletteId}>
					<AnimatePresence initial={false}>
						{brand.colors.map((color, i) => (
							<motion.li
								// Swatches have no identity beyond their position (two can share a color).
								// biome-ignore lint/suspicious/noArrayIndexKey: see above
								key={i}
								className="ob-swatch"
								initial={{ opacity: 0 }}
								animate={{ opacity: 1 }}
								exit={{ opacity: 0 }}
								transition={{ duration: 0.12 }}
							>
								<Swatch
									color={color}
									role={SWATCH_ROLES[i] ?? "Accent"}
									onColor={(c) => setColor(i, c)}
									onRemove={brand.colors.length > MIN_COLORS ? () => set({ colors: brand.colors.filter((_, j) => j !== i) }) : null}
								/>
							</motion.li>
						))}
						{brand.colors.length < MAX_COLORS && (
							<li key="add" className="ob-swatch is-add">
								<button
									type="button"
									className="ob-swatch-add"
									onClick={() => set({ colors: [...brand.colors, brand.colors[0] ?? "#1E88E5"] })}
								>
									Add
								</button>
							</li>
						)}
					</AnimatePresence>
				</ul>
				<span className="vm-hint" id={presetsId}>
					Or start from a palette
				</span>
				<fieldset className="ob-presets" aria-labelledby={presetsId}>
					{PALETTES.map((p) => {
						const active = p.colors.length === brand.colors.length && p.colors.every((c, i) => c === brand.colors[i]);
						return (
							<motion.button
								key={p.name}
								type="button"
								className="ob-preset"
								aria-pressed={active}
								onClick={() => set({ colors: [...p.colors] })}
							>
								<span className="ob-preset-strip" aria-hidden="true">
									{p.colors.map((c) => (
										<span key={c} style={{ background: c }} />
									))}
								</span>
								<span className="ob-preset-name">{p.name}</span>
								{active && <CheckIcon size={13} />}
							</motion.button>
						);
					})}
				</fieldset>
			</div>

			<div className="ob-field-row">
				<FontPicker label="Heading font" value={brand.headingFont} fonts={fonts} onChange={(f) => set({ headingFont: f })} />
				<FontPicker label="Body font" value={brand.bodyFont} fonts={fonts} onChange={(f) => set({ bodyFont: f })} />
			</div>

			<div className="ob-field">
				<span className="vm-label" id={logoId}>
					Logo <span className="vm-label-dim">optional</span>
				</span>
				<LogoDrop logo={brand.logo} labelledBy={logoId} onLogo={(logo) => set({ logo })} />
			</div>
		</div>
	);
}

function Swatch({
	color,
	role,
	onColor,
	onRemove,
}: {
	color: string;
	role: string;
	onColor(c: string): void;
	onRemove: (() => void) | null;
}) {
	const [text, setText] = useState(color);
	const hexId = useId();
	useEffect(() => {
		setText((t) => (normalizeHex(t) === color ? t : color));
	}, [color]);
	const valid = normalizeHex(text) !== null;
	return (
		<>
			<label className="ob-swatch-chip" style={{ background: color, color: readableOn(color) }}>
				<input
					type="color"
					value={color.toLowerCase()}
					aria-label={`${role} color`}
					onChange={(e) => onColor(e.target.value.toUpperCase())}
				/>
			</label>
			<span className="ob-swatch-meta">
				<span className="ob-swatch-role">{role}</span>
				<input
					id={hexId}
					className="ob-swatch-hex"
					aria-label={`${role} hex value`}
					aria-invalid={!valid}
					spellCheck={false}
					maxLength={7}
					value={text}
					onChange={(e) => {
						setText(e.target.value);
						const hex = normalizeHex(e.target.value);
						if (hex) onColor(hex);
					}}
					onBlur={() => setText(color)}
				/>
			</span>
			{onRemove && (
				<button type="button" className="ob-swatch-remove" onClick={onRemove} aria-label={`Remove the ${role.toLowerCase()} color`}>
					<CloseIcon size={11} />
				</button>
			)}
		</>
	);
}

interface FontPickerProps {
	label: string;
	value: string | null;
	fonts: readonly string[];
	onChange(font: string): void;
}

/** A button that opens a searchable list of the studio's fonts, each shown in its own face. */
function FontPicker({ label, value, fonts, onChange }: FontPickerProps) {
	const labelId = useId();
	const buttonId = useId();
	const listId = useId();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const rootRef = useRef<HTMLDivElement>(null);
	const buttonRef = useRef<HTMLButtonElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const filtered = fonts.filter((f) => f.toLowerCase().includes(query.trim().toLowerCase()));

	useEffect(() => {
		if (!open) return;
		const onPointer = (e: PointerEvent) => {
			if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", onPointer);
		return () => document.removeEventListener("pointerdown", onPointer);
	}, [open]);

	useEffect(() => {
		if (open) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
	}, [open, active]);

	const openList = () => {
		setQuery("");
		setActive(Math.max(0, value ? fonts.indexOf(value) : 0));
		setOpen(true);
	};
	const choose = (font: string) => {
		onChange(font);
		setOpen(false);
		buttonRef.current?.focus();
	};

	const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			const n = filtered.length;
			if (n > 0) setActive((a) => (e.key === "ArrowDown" ? (a + 1) % n : (a - 1 + n) % n));
		} else if (e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			const font = filtered[active];
			if (font) choose(font);
		} else if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			setOpen(false);
			buttonRef.current?.focus();
		} else if (e.key === "Tab") {
			setOpen(false);
		}
	};

	const optionId = (i: number) => `${listId}-${i}`;

	return (
		<div className="ob-field ob-font" ref={rootRef}>
			<span className="vm-label" id={labelId}>
				{label}
			</span>
			<button
				ref={buttonRef}
				id={buttonId}
				type="button"
				className="ob-font-button"
				aria-haspopup="listbox"
				aria-expanded={open}
				aria-labelledby={`${labelId} ${buttonId}`}
				onClick={() => (open ? setOpen(false) : openList())}
				onKeyDown={(e) => {
					if (e.key === "ArrowDown" && !open) {
						e.preventDefault();
						openList();
					}
				}}
			>
				<span className="ob-font-name" style={{ fontFamily: value ? `"${value}"` : undefined }}>
					{value ?? "Choose a font"}
				</span>
				<ChevronDownIcon size={15} />
			</button>
			<AnimatePresence>
				{open && (
					<motion.div
						className="ob-font-pop"
						initial={{ opacity: 0, y: -4, scale: 0.98 }}
						animate={{ opacity: 1, y: 0, scale: 1 }}
						exit={{ opacity: 0, y: -4 }}
						transition={{ duration: 0.12, ease: [0.2, 0, 0, 1] }}
					>
						<div>
							<input
								className="vm-search-input"
								role="combobox"
								aria-label={`Search ${label.toLowerCase()}s`}
								aria-expanded="true"
								aria-controls={listId}
								aria-autocomplete="list"
								aria-activedescendant={filtered[active] ? optionId(active) : undefined}
								placeholder="Search fonts"
								autoComplete="off"
								spellCheck={false}
								// The popover opens from a click; moving focus into its search box is the expected next step.
								// biome-ignore lint/a11y/noAutofocus: see above
								autoFocus
								value={query}
								onChange={(e) => {
									setQuery(e.target.value);
									setActive(0);
								}}
								onKeyDown={onSearchKey}
							/>
						</div>
						<div className="ob-font-list" role="listbox" id={listId} aria-label={label} ref={listRef}>
							{filtered.length === 0 && <p className="vm-hint ob-font-none">No fonts match “{query}”.</p>}
							{filtered.map((font, i) => (
								// Options are picked with the pointer or from the search box (aria-activedescendant), so they
								// take no tab stop; the combobox input handles the keyboard.
								// biome-ignore lint/a11y/useKeyWithClickEvents: see above
								<div
									key={font}
									id={optionId(i)}
									role="option"
									tabIndex={-1}
									aria-selected={font === value}
									data-index={i}
									data-active={i === active || undefined}
									className="ob-font-option"
									onPointerEnter={() => setActive(i)}
									onPointerDown={(e) => e.preventDefault()}
									onClick={() => choose(font)}
								>
									<span style={{ fontFamily: `"${font}"` }}>{font}</span>
									{font === value && <CheckIcon size={14} />}
								</div>
							))}
						</div>
					</motion.div>
				)}
			</AnimatePresence>
		</div>
	);
}

function LogoDrop({ logo, labelledBy, onLogo }: { logo: BrandKit["logo"]; labelledBy: string; onLogo(logo: BrandKit["logo"]): void }) {
	const inputRef = useRef<HTMLInputElement>(null);
	const [error, setError] = useState<string | null>(null);
	const [dragging, setDragging] = useState(false);

	const accept = (file: File | undefined) => {
		if (!file) return;
		if (!LOGO_TYPES.includes(file.type)) {
			setError("Use a PNG, SVG or JPG file.");
			return;
		}
		if (file.size > LOGO_MAX_BYTES) {
			setError(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 2 MB.`);
			return;
		}
		const reader = new FileReader();
		reader.onload = () => {
			const result = reader.result;
			if (typeof result === "string" && result.startsWith("data:image/")) {
				setError(null);
				onLogo({ dataUrl: result, name: file.name });
			} else setError("That file couldn't be read as an image.");
		};
		reader.onerror = () => setError("That file couldn't be read.");
		reader.readAsDataURL(file);
	};

	const onDrop = (e: DragEvent<HTMLElement>) => {
		e.preventDefault();
		setDragging(false);
		accept(e.dataTransfer.files[0]);
	};
	const dragProps = {
		onDragOver: (e: DragEvent<HTMLElement>) => {
			e.preventDefault();
			setDragging(true);
		},
		onDragLeave: () => setDragging(false),
		onDrop,
	};

	return (
		<div className="ob-logo">
			{logo ? (
				<div className="ob-logo-file" data-dragging={dragging || undefined} {...dragProps}>
					<span className="ob-logo-thumb">
						{/* biome-ignore lint/performance/noImgElement: a user-uploaded data URL; Next.js image optimisation doesn't apply */}
						<img src={logo.dataUrl} alt="Your logo" />
					</span>
					<span className="ob-logo-name vm-ellipsis" title={logo.name}>
						{logo.name}
					</span>
					<button type="button" className="vm-btn is-ghost is-small" onClick={() => inputRef.current?.click()}>
						Replace
					</button>
					<button type="button" className="vm-btn is-ghost is-small" onClick={() => onLogo(null)}>
						Remove
					</button>
				</div>
			) : (
				<button
					type="button"
					className="ob-logo-drop"
					data-dragging={dragging || undefined}
					aria-describedby={`${labelledBy}-hint`}
					onClick={() => inputRef.current?.click()}
					{...dragProps}
				>
					<span className="ob-logo-copy">
						<span className="ob-logo-title">{dragging ? "Drop it here" : "Drop your logo or click to upload"}</span>
						<span className="vm-hint" id={`${labelledBy}-hint`}>
							PNG, SVG or JPG, up to 2 MB
						</span>
					</span>
				</button>
			)}
			<input
				ref={inputRef}
				type="file"
				accept={LOGO_TYPES.join(",")}
				hidden
				onChange={(e) => {
					accept(e.target.files?.[0]);
					e.target.value = "";
				}}
			/>
			{error && (
				<p className="vm-inline-error" role="alert">
					{error}
				</p>
			)}
		</div>
	);
}
