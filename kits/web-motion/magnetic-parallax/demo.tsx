import { Magnetic } from "@/components/motion/Magnetic";
import { ParallaxLayers } from "@/components/motion/ParallaxLayers";

export default function Demo() {
	return (
		<main className="bg-[#14120b] text-[#eeede8]">
			<ParallaxLayers
				className="h-dvh"
				layers={[
					{ depth: 0.2, content: <p className="absolute inset-0 grid place-items-center text-[22vw] font-black text-[#e6c254]">HEAT</p> },
					{
						depth: 0.8,
						className: "absolute left-[18%] top-[20%] size-[12vw]",
						content: <div className="size-full rotate-12 rounded-full bg-red-600" />,
					},
					{
						depth: -0.6,
						className: "absolute right-[16%] bottom-[18%] size-[8vw]",
						content: <div className="size-full rounded-full bg-orange-500" />,
					},
					{
						depth: 1.2,
						className: "absolute right-[30%] top-[12%] size-[5vw]",
						content: <div className="size-full rounded-full bg-neutral-800" />,
					},
				]}
			>
				<div className="absolute inset-x-0 bottom-16 flex justify-center">
					<Magnetic>
						<a href="#order" className="inline-block rounded-full bg-[#e6c254] px-8 py-4 font-semibold text-[#14120b]">
							Order now
						</a>
					</Magnetic>
				</div>
			</ParallaxLayers>
			<section className="h-dvh" id="order" />
		</main>
	);
}
