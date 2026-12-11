import { ProductStage3D } from "@/components/motion/ProductStage3D";

function BottlePhoto() {
	return (
		<div className="flex h-full items-center justify-center">
			<div className="h-[60%] w-[18%] rounded-[40%_40%_12%_12%/20%_20%_5%_5%] bg-gradient-to-b from-orange-400 to-red-700" />
		</div>
	);
}

export default function Demo() {
	return (
		<main className="bg-[#14120b] text-[#eeede8]">
			<ProductStage3D
				className="h-dvh w-full"
				label="Solar hot sauce in a glass bottle"
				fallback={<BottlePhoto />}
				backdropText="SOLAR"
				labelText="SOLAR"
			/>
			<section className="flex h-dvh items-center justify-center">
				<p className="text-3xl">Scroll turns the bottle.</p>
			</section>
		</main>
	);
}
