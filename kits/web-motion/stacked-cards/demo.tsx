import { StackedCards } from "@/components/motion/StackedCards";

const steps = [
	{ title: "Pick the chillies", colour: "#e2531b" },
	{ title: "Roast and ferment", colour: "#e6c254" },
	{ title: "Blend by hand", colour: "#9c8fd0" },
	{ title: "Bottle it warm", colour: "#3dd68c" },
];

export default function Demo() {
	return (
		<main className="bg-neutral-950 px-[6vw] text-neutral-950">
			<section className="flex h-dvh items-center text-5xl font-semibold text-white">How it's made</section>
			<StackedCards>
				{steps.map((s, i) => (
					<article key={s.title} className="flex h-[70vh] flex-col justify-between rounded-3xl p-10" style={{ backgroundColor: s.colour }}>
						<p className="text-sm font-semibold">Step {i + 1}</p>
						<h2 className="text-6xl font-black">{s.title}</h2>
					</article>
				))}
			</StackedCards>
			<section className="h-dvh" />
		</main>
	);
}
