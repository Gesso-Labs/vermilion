/* The brand kit (StudioApi.brand): validation, its store and the brand block of the agent's context.
   DOM-free so it is unit-testable; persisted with the studio settings by studio-api.ts. */
import { z } from "zod";
import type { BrandKit } from "./api";
import { createStore, jsonEqual } from "./store";

export const MAX_BRAND_COLORS = 6;
/** Longest accepted logo data URL (~3 MB of text, a 2 MB image after base64). */
export const MAX_LOGO_DATA_URL = 3 * 1024 * 1024;
const MAX_NAME = 120;
const MAX_FONT = 100;
const MAX_FILE_NAME = 255;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const LOGO_DATA_URL = /^data:image\/(?:png|jpeg|jpg|svg\+xml|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

export type BrandResult = { ok: true; kit: BrandKit } | { ok: false; error: string };

/** An optional font family name; blank becomes null. */
const FontName = (label: string) =>
	z
		.string({ error: `${label} must be a font name.` })
		.trim()
		.max(MAX_FONT, { error: `${label} is too long.` })
		.transform((font) => font || null)
		.nullish()
		.transform((font) => font ?? null);

const LOGO_ERROR = "The logo must have a data URL and a file name.";
const Logo = z
	.object(
		{
			dataUrl: z
				.string({ error: LOGO_ERROR })
				.max(MAX_LOGO_DATA_URL, { error: "The logo is too large (keep it under 2 MB)." })
				.regex(LOGO_DATA_URL, { error: "The logo must be a PNG, JPG, SVG, WebP or GIF image." }),
			name: z.string({ error: LOGO_ERROR }).transform((name) => name.trim().slice(0, MAX_FILE_NAME) || "logo"),
		},
		{ error: LOGO_ERROR },
	)
	.nullish()
	.transform((logo) => logo ?? null);

const hexError = (issue: { input?: unknown }) => `"${String(issue.input)}" is not a hex color like #FF5230.`;
const Color = z
	.string({ error: hexError })
	.trim()
	.regex(HEX, { error: hexError })
	.transform((c) => c.toLowerCase());

/** A brand kit from an untrusted source (saved settings, callers of `studio.brand.set`), normalized. */
const BrandKitSchema = z.object(
	{
		name: z
			.string({ error: "The brand name must be text." })
			.trim()
			.max(MAX_NAME, { error: `The brand name is longer than ${MAX_NAME} characters.` }),
		colors: z
			.array(Color, { error: "Brand colors must be a list." })
			.max(MAX_BRAND_COLORS, { error: `A brand kit has at most ${MAX_BRAND_COLORS} colors.` }),
		headingFont: FontName("The heading font"),
		bodyFont: FontName("The body font"),
		logo: Logo,
	},
	{ error: "A brand kit must be an object." },
) satisfies z.ZodType<BrandKit, unknown>;

/** Validates (and normalizes) an untrusted brand kit; the error is the first problem, in plain words. */
export function parseBrandKit(value: unknown): BrandResult {
	const parsed = BrandKitSchema.safeParse(value);
	if (parsed.success) return { ok: true, kit: parsed.data };
	return { ok: false, error: parsed.error.issues[0]?.message ?? "The brand kit is invalid." };
}

/** The brand block appended to the studio context of each prompt (empty without a kit). */
export function brandContext(kit: BrandKit | null): string {
	if (!kit) return "";
	const parts = [`Brand kit${kit.name ? ` "${kit.name}"` : ""}:`];
	if (kit.colors.length) parts.push(`colors ${kit.colors.join(", ")} (most important first);`);
	if (kit.headingFont) parts.push(`heading font ${kit.headingFont};`);
	if (kit.bodyFont) parts.push(`body font ${kit.bodyFont};`);
	if (kit.logo) parts.push(`logo "${kit.logo.name}" (when the user sends it, it is attached to the message as an image);`);
	parts.push("use the brand unless the user asks otherwise.");
	return parts.join(" ");
}

export interface BrandStore {
	getSnapshot(): BrandKit | null;
	subscribe(listener: () => void): () => void;
	/** Replaces the kit (already validated); keeps the old object when nothing changed. */
	replace(kit: BrandKit | null): void;
}

export function createBrandStore(): BrandStore {
	const store = createStore<BrandKit | null>(null);
	return {
		getSnapshot: store.getSnapshot,
		subscribe: store.subscribe,
		replace(kit) {
			if (!jsonEqual(store.getSnapshot(), kit)) store.set(kit ? Object.freeze(kit) : null);
		},
	};
}

/** The single brand store of this page. */
export const brandStore = createBrandStore();
