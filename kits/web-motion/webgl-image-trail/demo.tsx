import { ImageTrailReveal } from "@/components/motion/ImageTrailReveal";

export default function Demo() {
	return (
		<main className="bg-black">
			<ImageTrailReveal
				className="h-dvh"
				top="/library-samples/poster.jpg"
				reveal="/library-samples/reveal.jpg"
				label="A test pattern; the pointer reveals its inverted colours"
			/>
		</main>
	);
}
