import { ProductCarouselRing } from "@/components/motion/ProductCarouselRing";

const flavours = [
	{ id: "berry", label: "Berry / Rose", background: "#9C8FD0", ink: "#34284A", bowl: "#f472b6" },
	{ id: "pistachio", label: "Pistachio / Cream", background: "#E8A0B4", ink: "#4A1F33", bowl: "#a3e635" },
	{ id: "mango", label: "Mango / Passion", background: "#F5D4BA", ink: "#5A3216", bowl: "#fb923c" },
	{ id: "choc", label: "Dark choc / Hazelnut", background: "#C49A9A", ink: "#3B2222", bowl: "#78350f" },
	{ id: "blueberry", label: "Blueberry / Lavender", background: "#EBD98A", ink: "#2D2F63", bowl: "#6366f1" },
];

export default function Demo() {
	return (
		<main>
			<ProductCarouselRing
				className="h-dvh"
				label="Flavours"
				items={flavours.map((f) => ({
					id: f.id,
					label: f.label,
					background: f.background,
					ink: f.ink,
					content: (
						<div className="aspect-square rounded-full border-[6px] border-white/80 p-[12%]" style={{ backgroundColor: f.bowl }}>
							<div className="size-full rounded-full bg-white/30" />
						</div>
					),
				}))}
			>
				<h1 className="absolute bottom-[6vh] left-[6vw] text-[12vw] font-black leading-none tracking-tight">GELATO LAB</h1>
			</ProductCarouselRing>
		</main>
	);
}
