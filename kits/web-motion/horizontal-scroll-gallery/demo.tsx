import { HorizontalScrollGallery } from "@/components/motion/HorizontalScrollGallery";

const colours = ["#e6c254", "#e2531b", "#9c8fd0", "#3dd68c", "#f472b6", "#60a5fa"];

export default function Demo() {
	return (
		<main className="bg-neutral-950 text-neutral-100">
			<section className="flex h-dvh items-center justify-center text-5xl font-semibold">The collection →</section>
			<HorizontalScrollGallery header={<h2 className="mb-8 px-[6vw] text-sm uppercase tracking-[0.2em]">Six flavours</h2>}>
				{colours.map((c, i) => (
					<article
						key={c}
						className="flex h-[60vh] w-[70vw] flex-col justify-end rounded-2xl p-8 text-neutral-950 first:ml-[6vw] last:mr-[6vw] md:w-[36vw]"
						style={{ backgroundColor: c }}
					>
						<p className="text-6xl font-black">0{i + 1}</p>
					</article>
				))}
			</HorizontalScrollGallery>
			<section className="flex h-dvh items-center justify-center text-3xl">After the gallery</section>
		</main>
	);
}
