import { Marquee } from "@/components/motion/Marquee";

const quotes = [
	"“The best hot sauce of the year.” — Bon Appétit",
	"“Bright, slow, addictive.” — Eater",
	"“A cult bottle.” — The Guardian",
	"“Pure sunshine.” — Food52",
];

export default function Demo() {
	return (
		<main className="flex min-h-dvh flex-col justify-center gap-10 bg-[#14120b] text-[#e6c254]">
			<Marquee
				label="Press"
				items={quotes.map((q) => (
					<span key={q} className="text-3xl font-semibold whitespace-nowrap">
						{q}
					</span>
				))}
			/>
			<Marquee
				label="Words"
				direction="right"
				speed={120}
				gap={32}
				items={["SMALL BATCH", "✺", "SLOW BURN", "✺", "REAL CHILLIES", "✺"].map((w, i) => (
					<span key={`${w}-${i}`} className="text-7xl font-black">
						{w}
					</span>
				))}
			/>
		</main>
	);
}
