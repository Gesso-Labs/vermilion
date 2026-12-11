import { ImageSequenceScrub } from "@/components/motion/ImageSequenceScrub";

export default function Demo() {
	return (
		<main className="bg-black text-white">
			<section className="flex h-dvh items-center justify-center text-5xl font-semibold">Scroll to play</section>
			<ImageSequenceScrub src="/library-samples/seq/frame-{frame}.jpg" frameCount={48} label="A test pattern sweeping across the screen">
				<p className="absolute bottom-10 left-10 text-4xl font-bold">Every frame, on your scroll.</p>
			</ImageSequenceScrub>
			<section className="h-dvh" />
		</main>
	);
}
