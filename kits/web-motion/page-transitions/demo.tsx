import Link from "next/link";
import { PageLoader } from "@/components/motion/PageLoader";
import { PageTransition } from "@/components/motion/PageTransition";

export default function Demo() {
	return (
		<PageTransition>
			<PageLoader label="Helio & Co" everyLoad />
			<main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-[#e6c254] text-[#14120b]">
				<h1 className="text-[10vw] font-black leading-none">HELIO & CO</h1>
				<Link href="/demo/page-transitions?again=1" className="underline">
					Navigate again
				</Link>
			</main>
		</PageTransition>
	);
}
