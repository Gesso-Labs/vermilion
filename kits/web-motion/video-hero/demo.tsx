import { VideoHero } from "@/components/motion/VideoHero";

export default function Demo() {
	return (
		<main className="bg-black text-white">
			<VideoHero src="/library-samples/clip.mp4" poster="/library-samples/poster.jpg">
				<div className="mt-auto p-[6vw]">
					<h1 className="text-[9vw] font-black leading-none tracking-tight">Made by hand.</h1>
				</div>
			</VideoHero>
			<VideoHero src="/library-samples/clip.mp4" poster="/library-samples/poster.jpg" mode="scroll" scrollLength={2} overlay={0.1}>
				<p className="m-auto text-4xl font-semibold">Scroll scrubs the film</p>
			</VideoHero>
		</main>
	);
}
