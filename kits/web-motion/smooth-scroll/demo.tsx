import { ScrollToTop } from "@/components/motion/ScrollToTop";
import { SmoothScroll } from "@/components/motion/SmoothScroll";

const sections = ["Slow", "Weighted", "Inertial", "Calm"];

export default function Demo() {
	return (
		<SmoothScroll lerp={0.08}>
			<main className="bg-neutral-950 text-neutral-100">
				{sections.map((word, i) => (
					<section key={word} id={`s${i}`} className="flex h-dvh items-center justify-center border-b border-neutral-800">
						<h2 className="text-[16vw] font-semibold leading-none tracking-tight">{word}</h2>
					</section>
				))}
				<div className="flex justify-center py-16">
					<ScrollToTop className="rounded-full border border-neutral-600 px-5 py-2 text-sm">Back to top</ScrollToTop>
				</div>
			</main>
		</SmoothScroll>
	);
}
