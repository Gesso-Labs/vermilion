import { PinnedScrollStory } from "@/components/motion/PinnedScrollStory";

function Bottle() {
	return (
		<div className="relative h-[46vh] w-[16vh] md:h-[60vh] md:w-[21vh]">
			<div className="absolute left-1/2 top-0 h-[14%] w-[34%] -translate-x-1/2 rounded-t-md bg-red-800" />
			<div className="absolute inset-x-0 bottom-0 top-[12%] rounded-[38%_38%_14%_14%/22%_22%_6%_6%] bg-gradient-to-b from-orange-400 to-red-700">
				<div className="absolute inset-x-[10%] top-[38%] grid h-[30%] place-items-center rounded bg-neutral-950 text-xs font-bold tracking-widest text-amber-300">
					SOLAR
				</div>
			</div>
		</div>
	);
}

export default function Demo() {
	return (
		<main className="text-neutral-100">
			<section className="flex h-dvh items-center justify-center bg-neutral-950">
				<h1 className="text-6xl font-semibold tracking-tight">Scroll</h1>
			</section>
			<PinnedScrollStory
				product={<Bottle />}
				scenes={[
					{
						eyebrow: "01 — Heat",
						title: "Bright heat. Deep flavour.",
						body: "Habanero, roasted garlic and lime.",
						pose: { x: 18, rotate: -8 },
						background: "#14120b",
					},
					{
						eyebrow: "02 — Batch",
						title: "Made in small batches.",
						body: "Forty bottles a day, by hand.",
						align: "right",
						pose: { x: -18, rotate: 10, scale: 1.1 },
						background: "#3b1d0e",
					},
					{
						eyebrow: "03 — Burn",
						title: "A slow burn that stays.",
						align: "left",
						pose: { x: 20, y: 4, rotate: 90, scale: 0.9 },
						background: "#4a1410",
					},
					{ eyebrow: "04 — Order", title: "Pour some sun.", align: "center", pose: { y: -8, scale: 1.2 }, background: "#14120b" },
				]}
			/>
			<section className="flex h-dvh items-center justify-center bg-neutral-950">
				<p className="text-2xl">After the story</p>
			</section>
		</main>
	);
}
