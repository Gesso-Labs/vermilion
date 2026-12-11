/** What people can make: artboard presets, preview mock copy and prompt ideas per format. */

export type FormatKind = "social" | "story" | "banner" | "slide" | "poster" | "web" | "app";

/** How the New design dialog and Home group the formats. */
export type FormatGroup = "social" | "marketing" | "print" | "web";

export const FORMAT_GROUPS: readonly { id: FormatGroup; name: string }[] = [
	{ id: "social", name: "Social" },
	{ id: "marketing", name: "Marketing" },
	{ id: "print", name: "Presentations & print" },
	{ id: "web", name: "Mock-ups (image)" },
];

export interface Format {
	id: string;
	name: string;
	width: number;
	height: number;
	/** Shown under the size on the card (e.g. "297 × 420 mm"). */
	note?: string;
	kind: FormatKind;
	group: FormatGroup;
	/** "an Instagram post", used in prompts. */
	noun: string;
	/** What the first design should be, used to prefill the prompt. */
	idea: string;
	/** One-click prompt ideas for this format. */
	suggestions: string[];
	/** Headline of the preview mock. */
	headline: string;
	/** Supporting line of the preview mock. */
	body: string;
	cta: string;
}

export const FORMATS: readonly Format[] = [
	{
		id: "instagram-post",
		name: "Instagram post",
		width: 1080,
		height: 1350,
		kind: "social",
		group: "social",
		noun: "an Instagram post",
		idea: "announce a new product with a bold headline, a striking hero visual and a short call to action",
		suggestions: [
			"Product launch with a bold headline and a hero shot",
			"Quote card with a big serif quote and the author's name",
			"Before / after split with a short caption",
			"Event announcement with date, time and place",
		],
		headline: "Made to move.",
		body: "The new everyday collection, out now.",
		cta: "Shop the drop",
	},
	{
		id: "story",
		name: "Story",
		width: 1080,
		height: 1920,
		kind: "story",
		group: "social",
		noun: "an Instagram story",
		idea: "tease a limited offer with a full-bleed visual, a countdown feel and a swipe-up call to action",
		suggestions: [
			"Limited offer with a countdown and a swipe-up button",
			"Behind-the-scenes teaser with a handwritten note",
			"Poll asking followers to pick the next product",
		],
		headline: "Summer starts here",
		body: "48 hours only. Swipe up before it's gone.",
		cta: "Swipe up",
	},
	{
		id: "square",
		name: "Square post",
		width: 1080,
		height: 1080,
		kind: "social",
		group: "social",
		noun: "a square social post",
		idea: "share a fresh arrival with a centered product, a punchy title and the price",
		suggestions: [
			"New arrival with a centered product and the price",
			"Customer review with five stars and a portrait",
			"Tip of the week with a numbered list",
		],
		headline: "Fresh drop",
		body: "Small batch, big flavour. Available Friday.",
		cta: "Get yours",
	},
	{
		id: "youtube-thumbnail",
		name: "YouTube thumbnail",
		width: 1280,
		height: 720,
		kind: "banner",
		group: "social",
		noun: "a YouTube thumbnail",
		idea: "make a video thumbnail with a big three-word title, an expressive portrait and one strong accent colour",
		suggestions: [
			"Tutorial thumbnail with a portrait and a three-word title",
			"Review thumbnail with the product, a score and a bold label",
			"Vlog thumbnail with a location and a big date",
		],
		headline: "I tried it all",
		body: "30 days, one camera, zero excuses.",
		cta: "New video",
	},
	{
		id: "ad-banner",
		name: "Ad banner",
		width: 1200,
		height: 628,
		kind: "banner",
		group: "marketing",
		noun: "an ad banner",
		idea: "promote a seasonal sale with a clear offer on the left, a product visual on the right and a strong button",
		suggestions: [
			"Seasonal sale: offer on the left, product on the right",
			"App install ad with a phone mockup and store badges",
			"Webinar invite with the speaker's photo and the date",
		],
		headline: "Built for the bold",
		body: "20% off everything this weekend.",
		cta: "Claim offer",
	},
	{
		id: "linkedin-banner",
		name: "LinkedIn banner",
		width: 1584,
		height: 396,
		kind: "banner",
		group: "marketing",
		noun: "a LinkedIn banner",
		idea: "create a profile banner with a short positioning line on the right and a calm abstract pattern",
		suggestions: [
			"Company banner with the tagline and a subtle pattern",
			"Personal banner with your role and three skills",
			"Hiring banner with the open roles and a link",
		],
		headline: "Building calm software",
		body: "Product design · Systems · Research",
		cta: "studio.example",
	},
	{
		id: "email-header",
		name: "Email header",
		width: 1200,
		height: 480,
		kind: "banner",
		group: "marketing",
		noun: "an email newsletter header",
		idea: "design a newsletter header with the logo, the issue title, the date and a soft product visual",
		suggestions: [
			"Monthly newsletter header with the issue number",
			"Launch email header with the product and a headline",
			"Holiday sale header with the offer and dates",
		],
		headline: "The May edition",
		body: "What we shipped, what we learned.",
		cta: "Read more",
	},
	{
		id: "slide",
		name: "Presentation slide",
		width: 1920,
		height: 1080,
		kind: "slide",
		group: "print",
		noun: "a presentation title slide",
		idea: "open a quarterly review with a confident title, a subtitle and one standout metric",
		suggestions: [
			"Title slide for a quarterly review with one key metric",
			"Three-column feature comparison",
			"Timeline of the product roadmap",
			"Team intro with portraits and roles",
		],
		headline: "Quarterly review",
		body: "Revenue up 38%, three new markets, one big bet.",
		cta: "Q3 · 2026",
	},
	{
		id: "poster",
		name: "Poster A3",
		width: 1240,
		height: 1754,
		note: "297 × 420 mm",
		kind: "poster",
		group: "print",
		noun: "an A3 event poster",
		idea: "advertise a live music night with an expressive headline, the line-up, the date and the venue",
		suggestions: [
			"Live music night with the line-up, date and venue",
			"Minimal exhibition poster with big typography",
			"Workshop poster with a schedule and a QR code",
		],
		headline: "Live at the Lighthouse",
		body: "Friday 14 March · Doors 8 pm · Free entry",
		cta: "lighthouse.live",
	},
	{
		id: "business-card",
		name: "Business card",
		width: 1050,
		height: 600,
		note: "3.5 × 2 in",
		kind: "banner",
		group: "print",
		noun: "a business card",
		idea: "lay out a business card front with the logo, a name, a role and contact details on a calm background",
		suggestions: [
			"Minimal card with the logo, name, role and email",
			"Two-tone card with the logo on one half",
			"Studio card with a bold monogram",
		],
		headline: "Alex Morgan",
		body: "Creative director · alex@studio.example",
		cta: "studio.example",
	},
	{
		id: "web-hero",
		name: "Website hero",
		width: 1440,
		height: 900,
		kind: "web",
		group: "web",
		noun: "a website hero section",
		idea: "introduce the product with a navigation bar, a big headline, a subheading, two buttons and a product visual",
		suggestions: [
			"SaaS hero with a headline, two buttons and a product screenshot",
			"Portfolio landing with a big name and selected work",
			"Restaurant homepage with a hero dish and a booking button",
		],
		headline: "Design that ships itself",
		body: "Plan, design and launch in one place, with an agent that sees every pixel.",
		cta: "Start free",
	},
	{
		id: "app-screen",
		name: "Mobile app screen",
		width: 390,
		height: 844,
		kind: "app",
		group: "web",
		noun: "a mobile app screen",
		idea: "design a home screen with a greeting, a highlight card, a list of recent items and a tab bar",
		suggestions: [
			"Home screen with a greeting, a highlight card and recent items",
			"Onboarding screen with an illustration and a sign-up button",
			"Profile screen with stats and settings",
		],
		headline: "Good morning, Alex",
		body: "You have 3 sessions planned today.",
		cta: "Start session",
	},
];

export const CUSTOM_FORMAT_ID = "custom";
export const CUSTOM_MIN = 16;
export const CUSTOM_MAX = 10000;

export const CUSTOM_FORMAT: Omit<Format, "width" | "height"> = {
	id: CUSTOM_FORMAT_ID,
	name: "Custom",
	kind: "social",
	group: "social",
	noun: "a design",
	idea: "make something striking with a clear focal point, a headline and a call to action",
	suggestions: [
		"A bold announcement with a headline and a call to action",
		"A clean product card with a photo, name and price",
		"An abstract typographic composition",
	],
	headline: "Your idea here",
	body: "A blank canvas, sized exactly how you need it.",
	cta: "Let's go",
};

/** Parses a custom size field: a whole number of pixels within the supported range, or null. */
export function parseDimension(value: string): number | null {
	if (!/^\s*\d{1,5}\s*$/.test(value)) return null;
	const n = Number(value);
	return n >= CUSTOM_MIN && n <= CUSTOM_MAX ? n : null;
}

/** The format for the current choice; custom sizes fall back to 1080 × 1080 until both fields are valid. */
export function resolveFormat(id: string, custom: { width: string; height: string }): Format {
	if (id === CUSTOM_FORMAT_ID) {
		return { ...CUSTOM_FORMAT, width: parseDimension(custom.width) ?? 1080, height: parseDimension(custom.height) ?? 1080 };
	}
	return FORMATS.find((f) => f.id === id) ?? FORMATS[0];
}

export interface Palette {
	name: string;
	/** Primary, secondary, background, text. */
	colors: string[];
}

/** Curated starting palettes. Order matches the swatch roles: primary, secondary, background, text. */
export const PALETTES: readonly Palette[] = [
	{ name: "Tide", colors: ["#1E88E5", "#5EEAD4", "#0B1A2B", "#E8F3FA"] },
	{ name: "Graphite", colors: ["#EDEDEF", "#8B8B94", "#0A0A0B", "#F7F7F8"] },
	{ name: "Grove", colors: ["#2F7D57", "#D4A64A", "#F4F0E6", "#1B2A21"] },
	{ name: "Bloom", colors: ["#FF4F9A", "#7A5CFF", "#FFF3F8", "#2A1633"] },
	{ name: "Ink & Lime", colors: ["#C8FF3D", "#7C7C86", "#111114", "#F5F5F2"] },
	{ name: "Dusk", colors: ["#F26B1D", "#B8236B", "#FFF6EC", "#3A0B20"] },
];

export const SWATCH_ROLES = ["Primary", "Secondary", "Background", "Text", "Accent", "Accent"] as const;
export const MAX_COLORS = 6;
export const MIN_COLORS = 2;

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Normalises "#abc", "abc" or "#AABBCC" to "#AABBCC"; null when it isn't a hex color. */
export function normalizeHex(value: string): string | null {
	const m = HEX.exec(value.trim());
	if (!m) return null;
	const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
	return `#${hex.toUpperCase()}`;
}

function channel(hex: string, i: number): number {
	const v = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
	return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a "#RRGGBB" color. */
export function luminance(hex: string): number {
	return 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
}

/** Near-black or near-white, whichever reads better on the given background. */
export function readableOn(hex: string): string {
	return luminance(hex) > 0.36 ? "#111114" : "#FFFFFF";
}

/** Fills the swatch roles from a 2–6 color palette. */
export function paletteRoles(colors: string[]) {
	const primary = colors[0] ?? "#1E88E5";
	const secondary = colors[1] ?? primary;
	const background = colors[2] ?? (luminance(primary) > 0.5 ? "#141418" : "#F7F4EF");
	const text = colors[3] ?? readableOn(background);
	return { primary, secondary, background, text, onPrimary: readableOn(primary) };
}
