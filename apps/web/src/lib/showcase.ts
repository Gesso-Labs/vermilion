/** Where Vermilion's source lives; the showcase sites are in its `examples/websites`. */
export const REPO_URL = "https://github.com/Gesso-Labs/vermilion";

const sourceOf = (dir: string) => `${REPO_URL}/tree/main/examples/websites/${dir}`;

/** What a run took, as the agent's session reported it. */
export interface ShowcaseStats {
	toolCalls: number;
	/** Prompts the build took (1 for a single prompt). */
	prompts: number;
	minutes?: number;
	/** Model cost in US dollars, when the provider reported it. */
	cost?: number;
}

/** A project Vermilion's agent built, shown on Home as a screen recording (public/showcase). */
export interface ShowcaseEntry {
	id: string;
	title: string;
	kind: "Website";
	/** One line for the card. */
	description: string;
	/** Muted screen recording (H.264 MP4) and its first good frame. */
	video: string;
	poster: string;
	/** Pixel size of the recording. */
	width: number;
	height: number;
	model: string;
	thinking: "low" | "medium" | "high";
	stats: ShowcaseStats;
	/** What the agent was given: the prompt itself, or a summary of a longer brief. */
	ask: { label: "Prompt" | "Brief"; text: string };
	/** Prefilled first prompt of "Build something like this". */
	prompt: string;
	/** The project's source on GitHub. */
	source: string;
}

export const SHOWCASE: readonly ShowcaseEntry[] = [
	{
		id: "mons",
		title: "MONS",
		kind: "Website",
		description: "A one-screen techwear hero with a WebGL unmask trail, recreated from a detailed brief.",
		video: "/showcase/mons.mp4",
		poster: "/showcase/mons-poster.jpg",
		width: 1440,
		height: 900,
		model: "Claude Opus 5.5",
		thinking: "high",
		stats: { toolCalls: 54, prompts: 1, minutes: 15, cost: 3.85 },
		ask: {
			label: "Brief",
			text: "A one-screen product hero for MONS, a fictional rain-shell brand: a hooded model in front of a giant wordmark, a WebGL “unmask” trail that reveals his face with a cherry-red rim, magnetic parallax, a pixel-font loader with a slice-glitch wipe, and kit pieces that open spec cards.",
		},
		prompt:
			"A one-screen product hero for a techwear brand: a model in front of a giant wordmark, a cursor trail that reveals a second image with a red rim, magnetic parallax on everything else, a pixel-font loader with a slice-glitch wipe, and kit pieces that open spec cards.",
		source: sourceOf("mons"),
	},
	{
		id: "blendy",
		title: "Blendy",
		kind: "Website",
		description: "A cold-pressed smoothie brand with a giant wordmark hero, a pinned scroll section and a flavour slider.",
		video: "/showcase/blendy.mp4",
		poster: "/showcase/blendy-poster.jpg",
		width: 1440,
		height: 900,
		model: "Claude Sonnet 5.5",
		thinking: "medium",
		stats: { toolCalls: 85, prompts: 2, cost: 0.69 },
		ask: {
			label: "Prompt",
			text: "Landing page for “Blendy”, a cold-pressed strawberry smoothie brand, in the style of award-winning sites: a huge “Strawberry” wordmark with the product in front, a scroll-driven section where the bottle stays pinned while three benefits reveal, a flavour slider, a final CTA.",
		},
		prompt:
			"Landing page for “Blendy”, a cold-pressed strawberry smoothie brand, in the style of award-winning sites: a huge “Strawberry” wordmark with the product in front, a scroll-driven section where the bottle stays pinned while three benefits reveal, a flavour slider, a final CTA.",
		source: sourceOf("blendy-smoothies"),
	},
	{
		id: "vermilion-landing",
		title: "Vermilion landing",
		kind: "Website",
		description: "Vermilion's own landing page, with a code-built studio mockup, how-it-works steps and a feature bento.",
		video: "/showcase/vermilion-landing.mp4",
		poster: "/showcase/vermilion-landing-poster.jpg",
		width: 1440,
		height: 900,
		model: "Claude Sonnet 5.5",
		thinking: "medium",
		stats: { toolCalls: 39, prompts: 1, minutes: 2 },
		ask: {
			label: "Prompt",
			text: "A next-level landing page for Vermilion: show the real product above the fold, short headline, proof next to claims, monochrome with one vermilion accent.",
		},
		prompt:
			"A next-level landing page for my product: show the real product above the fold, a short headline, proof next to claims, monochrome with one accent colour.",
		source: sourceOf("vermilion-landing"),
	},
];

/** The run's numbers as label/value rows (the showcase dialog). */
export function statRows({ model, thinking, stats }: ShowcaseEntry): { label: string; value: string }[] {
	const rows = [
		{ label: "Model", value: `${model}, thinking ${thinking}` },
		{ label: "Tool calls", value: stats.prompts > 1 ? `${stats.toolCalls} over ${stats.prompts} prompts` : String(stats.toolCalls) },
	];
	if (stats.minutes !== undefined) rows.push({ label: "Time", value: `${stats.minutes} min` });
	if (stats.cost !== undefined) rows.push({ label: "Cost", value: `$${stats.cost.toFixed(2)}` });
	return rows;
}

/** One line for a card: "Claude Opus 5.5 · 54 tool calls · 15 min". */
export function statLine({ model, stats }: ShowcaseEntry): string {
	const parts = [model, `${stats.toolCalls} tool calls`];
	if (stats.minutes !== undefined) parts.push(`${stats.minutes} min`);
	else if (stats.cost !== undefined) parts.push(`$${stats.cost.toFixed(2)}`);
	return parts.join(" · ");
}
