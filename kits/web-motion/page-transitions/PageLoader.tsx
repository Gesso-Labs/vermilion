"use client";

import { useEffect, useRef, useState } from "react";

export interface PageLoaderProps {
	/** Brand line under the counter, e.g. the site's name. */
	label?: string;
	/** Background and text colours. Default ["#0a0a0a", "#f5f5f4"]. */
	colors?: [background: string, text: string];
	/** Minimum seconds on screen, so the counter reads as intended. Default 1.2. */
	minDuration?: number;
	/** Show it on every load instead of once per visit. Default false. */
	everyLoad?: boolean;
}

/**
 * An intro loader for the first page of a visit: a counter runs to 100 while fonts and images load (at least
 * `minDuration`), then the panel slides up and is removed. Once per session; never under reduced motion. The server
 * renders it covering the page, so there's no flash of the page before it.
 */
export function PageLoader({ label, colors = ["#0a0a0a", "#f5f5f4"], minDuration = 1.2, everyLoad = false }: PageLoaderProps) {
	const panel = useRef<HTMLDivElement>(null);
	const counter = useRef<HTMLSpanElement>(null);
	const [done, setDone] = useState(false);

	useEffect(() => {
		const el = panel.current;
		if (!el) return;
		const seen = sessionStorage.getItem("page-loader:seen") === "1";
		sessionStorage.setItem("page-loader:seen", "1");
		if ((seen && !everyLoad) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setDone(true);
			return;
		}
		let frame = 0;
		let ready = false;
		const start = performance.now();
		const loaded =
			document.readyState === "complete"
				? Promise.resolve()
				: new Promise<void>((r) => window.addEventListener("load", () => r(), { once: true }));
		void Promise.all([loaded, document.fonts.ready]).then(() => {
			ready = true;
		});
		let shown = 0;
		const tick = (now: number) => {
			const elapsed = (now - start) / 1000;
			// Up to 90 on time alone; the last 10 wait for the page.
			const goal = ready && elapsed >= minDuration ? 100 : Math.min(90, (elapsed / minDuration) * 90);
			shown += (goal - shown) * 0.12;
			if (counter.current) counter.current.textContent = String(Math.round(shown)).padStart(3, "0");
			if (shown > 99.5) {
				const lift = el.animate([{ transform: "translateY(0)" }, { transform: "translateY(-100%)" }], {
					duration: 900,
					easing: "cubic-bezier(0.76, 0, 0.24, 1)",
					fill: "forwards",
				});
				lift.onfinish = () => setDone(true);
				return;
			}
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [minDuration, everyLoad]);

	if (done) return null;
	return (
		<div
			ref={panel}
			aria-hidden="true"
			className="fixed inset-0 z-[110] flex flex-col justify-end p-[6vw] motion-reduce:hidden"
			style={{ backgroundColor: colors[0], color: colors[1] }}
		>
			<span ref={counter} className="text-[18vw] font-semibold leading-none tabular-nums tracking-tight">
				000
			</span>
			{label && <span className="mt-4 text-sm uppercase tracking-[0.3em] opacity-70">{label}</span>}
		</div>
	);
}
