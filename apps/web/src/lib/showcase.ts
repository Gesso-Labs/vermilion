/** Where Vermilion's source lives; the showcase sites are in its `examples/websites`. */
export const REPO_URL = "https://github.com/Gesso-Labs/vermilion";

const sourceOf = (dir: string) => `${REPO_URL}/tree/main/examples/websites/${dir}`;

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
		ask: {
			label: "Prompt",
			text: "A next-level landing page for Vermilion: show the real product above the fold, short headline, proof next to claims, monochrome with one vermilion accent.",
		},
		prompt:
			"A next-level landing page for my product: show the real product above the fold, a short headline, proof next to claims, monochrome with one accent colour.",
		source: sourceOf("vermilion-landing"),
	},
];
