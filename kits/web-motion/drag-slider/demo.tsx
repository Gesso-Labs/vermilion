import type { CSSProperties } from "react";
import { DragSlider } from "@/components/motion/DragSlider";

const items = ["Solar", "Flare", "Ember", "Ash", "Lime", "Smoke", "Honey"];

export default function Demo() {
	return (
		<main
			className="flex min-h-dvh flex-col justify-center bg-neutral-950 py-20 text-white"
			style={{ "--slider-inset": "6vw" } as CSSProperties}
		>
			<h2 className="mb-8 px-[6vw] text-4xl font-semibold">Drag the range</h2>
			<DragSlider label="Flavours">
				{items.map((name, i) => (
					<article
						key={name}
						className="flex h-[50vh] w-[75vw] flex-col justify-end rounded-2xl bg-neutral-800 p-6 md:w-[26vw]"
						style={{ backgroundColor: `hsl(${20 + i * 40} 60% 45%)` }}
					>
						<p className="text-3xl font-black">{name}</p>
					</article>
				))}
			</DragSlider>
		</main>
	);
}
