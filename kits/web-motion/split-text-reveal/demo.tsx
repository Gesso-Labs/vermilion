import { SplitTextReveal } from "@/components/motion/SplitTextReveal";

export default function Demo() {
	return (
		<main className="bg-neutral-950 px-[6vw] text-neutral-100">
			<section className="flex h-dvh items-center">
				<SplitTextReveal
					as="h1"
					text={"Bright heat.\nDeep flavour."}
					by="chars"
					trigger="load"
					className="text-[11vw] font-black uppercase leading-[0.9] tracking-tight"
				/>
			</section>
			<section className="flex h-dvh items-center">
				<SplitTextReveal
					text="Small batches, real chillies and patience. A slow burn that keeps you coming back for more."
					by="lines"
					className="max-w-4xl text-5xl font-semibold leading-tight"
				/>
			</section>
			<section className="flex h-dvh items-center">
				<SplitTextReveal text="Pour some sun." by="words" scrub className="text-8xl font-bold" />
			</section>
		</main>
	);
}
